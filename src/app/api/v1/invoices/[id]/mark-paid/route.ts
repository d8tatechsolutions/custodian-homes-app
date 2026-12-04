import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody, resolveInvoiceActor } from "@/app/api/v1/_helpers";
import { recordInvoiceAudit } from "@/lib/audit-records";
import { PaymentRecordError, recordManualPayment } from "@/lib/invoice-payments";
import { canMarkPaid, serializeInvoice } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { invoiceMarkPaidInput } from "@/lib/schemas";
import { Invoice } from "@/models/Invoice";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid invoice id" }, { status: 400 });
  }

  // Portfolio-level gate first: staff with zero active assignments are denied
  // before the lookup so a missing id cannot be told apart from an existing one.
  const authError = await requirePermission(request, "invoice:mark-paid");
  if (authError) return authError;

  await connectToDatabase();
  const invoice = await Invoice.findById(id).lean();
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  // Resource-scoped policy stays after the lookup so fine-grained rules apply.
  const resourceAuthError = await requirePermission(request, "invoice:mark-paid", {
    resource: invoice,
  });
  if (resourceAuthError) return resourceAuthError;

  const actor = await resolveInvoiceActor(request, "invoice:mark-paid");
  if (actor instanceof NextResponse) return actor;

  if (actor.role === "caretaker" && !actor.assignedPropertyIds.includes(invoice.propertyId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (actor.role === "custodian" && actor.staffAssignmentBacked) {
    const coversProperty = actor.propertyScopeIds.includes(invoice.propertyId);
    const coversUnit = invoice.unitId && actor.assignedUnitIds.includes(invoice.unitId);
    if (!coversProperty && !coversUnit) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  if (
    actor.role === "admin" &&
    !actor.propertyScopeIds.includes(invoice.propertyId) &&
    !(invoice.unitId && actor.assignedUnitIds.includes(invoice.unitId))
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!canMarkPaid(invoice.status)) {
    return NextResponse.json(
      {
        error:
          invoice.status === "paid"
            ? "Invoice is already paid"
            : invoice.status === "draft"
              ? "Issue the draft before recording a payment"
              : "Invoice is void",
      },
      { status: 409 },
    );
  }

  const body = await readJsonBody(request);
  const parsed = invoiceMarkPaidInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payment payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  // One record per payment, with its own receipt (decisions PAY-2, PAY-3, PAY-4,
  // 2026-12-03): never dated before the invoice or in the future, cash needs a
  // receipt number, and a caretaker's entry waits for the owner or manager.
  const now = new Date();
  let result: Awaited<ReturnType<typeof recordManualPayment>>;
  try {
    result = await recordManualPayment({
      invoice,
      actor: { userId: actor.userId, role: actor.role },
      amount: parsed.data.amount,
      paidOn: parsed.data.paidAt ? new Date(parsed.data.paidAt) : undefined,
      method: parsed.data.method,
      reference: parsed.data.reference,
      notes: parsed.data.notes ?? parsed.data.description,
    });
  } catch (error) {
    if (error instanceof PaymentRecordError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
  const updated = result.invoice;

  if (!result.pendingConfirmation) {
    await recordInvoiceAudit(
      request,
      { userId: actor.userId, role: actor.role },
      "invoice.payment_recorded",
      invoice,
      invoice,
      updated,
      { amountThisPayment: (updated.amountPaid ?? 0) - (invoice.amountPaid ?? 0) },
    );
  }

  console.info(
    `[invoicing] mark-paid actor=${actor.userId} role=${actor.role} invoice=${id} pending=${result.pendingConfirmation} status=${updated.status}`,
  );

  return NextResponse.json({
    data: serializeInvoice(updated as typeof invoice, now),
    payment: { id: result.paymentId, pendingConfirmation: result.pendingConfirmation },
  });
}
