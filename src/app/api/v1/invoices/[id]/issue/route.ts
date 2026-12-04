import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  isDuplicateKeyError,
  isInvoiceNumberCollision,
  resolveInvoiceActor,
} from "@/app/api/v1/_helpers";
import { invoiceInScope } from "@/app/api/v1/invoices/_scope";
import { recordInvoiceAudit } from "@/lib/audit-records";
import { sendInvoiceEmail, soon } from "@/lib/document-emails";
import { nextInvoiceNumber } from "@/lib/invoice-numbering";
import { applyCreditToInvoice } from "@/lib/invoice-payments";
import {
  canIssue,
  computeDueDate,
  ISSUED_INVOICE_STATUS,
  isFuturePeriod,
  serializeInvoice,
} from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { Invoice } from "@/models/Invoice";

/**
 * Issue a draft template: `draft -> unpaid`.
 *
 * Reserves the invoice number atomically, stamps `issuedAt`, keeps the draft's
 * due date (or defaults it), and flips the status. Guarded on `status: "draft"`
 * so a second call (or a concurrent issue) gets 409 and never double-numbers.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid invoice id" }, { status: 400 });
  }

  const authError = await requirePermission(request, "invoice:manage");
  if (authError) return authError;

  await connectToDatabase();
  const actor = await resolveInvoiceActor(request, "invoice:manage");
  if (actor instanceof NextResponse) return actor;

  const invoice = await Invoice.findById(id).lean();
  if (!invoice || !invoiceInScope(invoice, actor)) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const resourceAuthError = await requirePermission(request, "invoice:manage", {
    resource: invoice,
  });
  if (resourceAuthError) return resourceAuthError;

  if (!canIssue(invoice.status)) {
    return NextResponse.json({ error: "Only a draft can be issued" }, { status: 409 });
  }
  if (!(invoice.amountDue > 0)) {
    return NextResponse.json(
      { error: "Set an amount greater than zero before issuing" },
      { status: 400 },
    );
  }
  const now = new Date();
  if (isFuturePeriod(invoice.period, now)) {
    return NextResponse.json(
      { error: "Cannot issue an invoice for a future month" },
      { status: 400 },
    );
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const invoiceNumber = await nextInvoiceNumber(invoice.ownerId, invoice.period, {
      billingAccountId: invoice.billingAccountId,
    });
    try {
      const updated = await Invoice.findOneAndUpdate(
        { _id: id, status: "draft" },
        {
          $set: {
            status: ISSUED_INVOICE_STATUS,
            invoiceNumber,
            issuedAt: now,
            dueDate: invoice.dueDate ?? computeDueDate(invoice.period),
            // INV-9: emailed to the tenant with its PDF.
            emailQueued: true,
            // TSK-2: a repair charge can be disputed for 7 days from now.
            ...(invoice.kind === "charge" && invoice.charge
              ? { "charge.disputeUntil": new Date(now.getTime() + 7 * 86_400_000) }
              : {}),
          },
        },
        { returnDocument: "after", runValidators: true },
      ).lean();
      if (!updated) {
        return NextResponse.json({ error: "This draft was already issued" }, { status: 409 });
      }
      await recordInvoiceAudit(
        request,
        { userId: actor.userId, role: actor.role },
        "invoice.issued",
        invoice,
        invoice,
        updated,
      );
      soon(() => sendInvoiceEmail(id));
      // The tenant's credit (an earlier overpayment) pays what it can of the new
      // invoice (decision PAY-1). Best-effort: the invoice is issued either way.
      let result = updated;
      try {
        const credited = await applyCreditToInvoice(updated as never);
        if (credited.applied > 0) result = credited.invoice as typeof updated;
      } catch (error) {
        console.error(`[invoicing] credit could not be applied invoice=${id}`, error);
      }
      return NextResponse.json({
        data: serializeInvoice(result, now, { includeServiceFeeItems: true }),
      });
    } catch (error) {
      if (isInvoiceNumberCollision(error)) continue;
      if (isDuplicateKeyError(error)) {
        return NextResponse.json(
          { error: "An invoice for this lease and month has already been issued" },
          { status: 409 },
        );
      }
      throw error;
    }
  }

  return NextResponse.json({ error: "Could not reserve a unique invoice number" }, { status: 409 });
}
