import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody, resolveInvoiceActor } from "@/app/api/v1/_helpers";
import { auditRequest, recordAudit } from "@/lib/audit-records";
import { runQueuedInvoiceEmails, soon } from "@/lib/document-emails";
import { generateInvoices } from "@/lib/invoice-run";
import { currentPeriod } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { invoiceGenerateInput } from "@/lib/schemas";

export async function POST(request: NextRequest) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const authError = await requirePermission(request, "invoice:generate");
  if (authError) return authError;

  const body = await readJsonBody(request);
  const parsed = invoiceGenerateInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid generate payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  await connectToDatabase();

  const actor = await resolveInvoiceActor(request, "invoice:generate");
  if (actor instanceof NextResponse) return actor;

  const now = new Date();
  const period = parsed.data.period ?? currentPeriod(now);
  if (period > currentPeriod(now)) {
    return NextResponse.json(
      { error: "Cannot generate invoices for future periods" },
      { status: 400 },
    );
  }

  const filter: Record<string, unknown> = { status: "active" };
  if (actor.role === "custodian") {
    if (actor.staffAssignmentBacked) {
      const scopes: Record<string, unknown>[] = [];
      if (actor.propertyScopeIds.length > 0) {
        scopes.push({ propertyId: { $in: actor.propertyScopeIds } });
      }
      if (actor.assignedUnitIds.length > 0) {
        scopes.push({ unitId: { $in: actor.assignedUnitIds } });
      }
      if (scopes.length === 0) {
        return NextResponse.json({ data: { generatedCount: 0, invoices: [] } }, { status: 201 });
      }
      filter.$or = scopes;
    } else {
      if (!actor.managedByOwnerId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      filter.ownerId = actor.managedByOwnerId;
    }
  }
  if (actor.role === "caretaker") {
    const scopes: Record<string, unknown>[] = [];
    if (actor.propertyScopeIds.length > 0) {
      scopes.push({ propertyId: { $in: actor.propertyScopeIds } });
    }
    if (actor.assignedUnitIds.length > 0) {
      scopes.push({ unitId: { $in: actor.assignedUnitIds } });
    }
    if (actor.assignedTenantIds.length > 0) {
      scopes.push({ tenantId: { $in: actor.assignedTenantIds } });
    }
    if (scopes.length === 0) {
      return NextResponse.json({ data: { generatedCount: 0, invoices: [] } }, { status: 201 });
    }
    filter.$or = scopes;
  }
  if (actor.role === "admin") {
    const scopes: Record<string, unknown>[] = [];
    if (actor.propertyScopeIds.length > 0) {
      scopes.push({ propertyId: { $in: actor.propertyScopeIds } });
    }
    if (actor.assignedUnitIds.length > 0) {
      scopes.push({ unitId: { $in: actor.assignedUnitIds } });
    }
    if (scopes.length === 0) {
      return NextResponse.json({ data: { generatedCount: 0, invoices: [] } }, { status: 201 });
    }
    filter.$or = scopes;
  }

  const { created, skipped: skippedCount } = await generateInvoices({
    leaseFilter: filter,
    period,
    now,
  });

  // INV-9: the new invoices go out by email right after this response.
  if (created > 0) soon(() => runQueuedInvoiceEmails(25_000));

  console.info(
    `[invoicing] generate actor=${actor.userId} role=${actor.role} period=${period} created=${created} skipped=${skippedCount}`,
  );

  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: "invoice.generated",
    entityType: "invoice-run",
    entityId: period,
    after: { period, created, skipped: skippedCount },
    request: auditRequest(request),
  });

  return NextResponse.json({
    data: { created, skipped: skippedCount },
    message: `Generated ${created} invoice(s) for ${period}, ${skippedCount} skipped`,
  });
}
