import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { accountOfTenantRecord, settleAccountRole } from "@/lib/account-role";
import { auditActorFrom } from "@/lib/audit-actor";
import { recordLeaseAudit } from "@/lib/audit-records";
import { connectToDatabase } from "@/lib/mongoose";
import { asSoftDeleteModel } from "@/lib/mongoose-soft-delete";
import { getTenantScope, requirePermission } from "@/lib/permissions";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { leaseUpdate } from "@/lib/schemas";
import { Invoice } from "@/models/Invoice";
import { Lease } from "@/models/Lease";

const LEASE_SAFE_FIELDS =
  "tenantId propertyId ownerId rentAmount frequency startDate endDate status notes createdAt updatedAt";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid lease id" }, { status: 400 });
  }

  const authError = await requirePermission(request, "lease:manage");
  if (authError) return authError;

  await connectToDatabase();

  const scope = await getTenantScope(request, "lease:manage");
  if (scope instanceof NextResponse) return scope;

  const lease = await Lease.findOne({ _id: id, ...scope.leaseFilter })
    .select(LEASE_SAFE_FIELDS)
    .lean();
  if (!lease) {
    return NextResponse.json({ error: "Lease not found" }, { status: 404 });
  }

  return NextResponse.json({ data: lease });
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid lease id" }, { status: 400 });
  }

  await connectToDatabase();
  const lease = await Lease.findById(id).lean();
  if (!lease) {
    return NextResponse.json({ error: "Lease not found" }, { status: 404 });
  }

  const authError = await requirePermission(request, "lease:manage", { resource: lease });
  if (authError) return authError;

  const body = await readJsonBody(request);
  const parsed = leaseUpdate.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid lease payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const rentChanges =
    parsed.data.rentAmount !== undefined && parsed.data.rentAmount !== lease.rentAmount;
  if (rentChanges) {
    // TEN-2: rent is the owner's or property manager's to set, and once a
    // month has been billed it changes only with notice (Change rent).
    const actor = await auditActorFrom(request);
    if (actor.role !== "admin" && actor.role !== "system-admin") {
      return NextResponse.json(
        { error: "Only the owner or the property manager can change the rent" },
        { status: 403 },
      );
    }
    const waiting = (lease.rentChanges ?? []).some(
      (c: { status?: string }) => c.status === "scheduled",
    );
    if (waiting || (await Invoice.exists({ leaseId: id }))) {
      return NextResponse.json(
        { error: "This lease has been billed. Use Change rent so the tenant gets notice." },
        { status: 409 },
      );
    }
  }

  const updateData: Record<string, unknown> = {};
  if (parsed.data.rentAmount !== undefined) updateData.rentAmount = parsed.data.rentAmount;
  if (parsed.data.startDate !== undefined) updateData.startDate = parsed.data.startDate;
  if (parsed.data.endDate !== undefined) updateData.endDate = parsed.data.endDate;
  if (parsed.data.status !== undefined) updateData.status = parsed.data.status;
  if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes;
  if (
    parsed.data.status === "ended" &&
    lease.status === "active" &&
    lease.endDate == null &&
    parsed.data.endDate === undefined
  ) {
    updateData.endDate = new Date();
  }

  const updated = await Lease.findOneAndUpdate({ _id: id }, updateData, {
    returnDocument: "after",
    runValidators: true,
  })
    .select(LEASE_SAFE_FIELDS)
    .lean();
  if (!updated) {
    return NextResponse.json({ error: "Lease not found" }, { status: 404 });
  }
  if (lease.status === "active" && updated.status === "ended") {
    const userId = await accountOfTenantRecord(String(lease.tenantId ?? ""));
    if (userId) await settleAccountRole(userId);
  }
  await recordLeaseAudit(
    request,
    await auditActorFrom(request),
    lease.status === "active" && updated.status === "ended" ? "lease.ended" : "lease.updated",
    lease,
    lease,
    updated,
  );

  return NextResponse.json({ data: updated });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid lease id" }, { status: 400 });
  }

  await connectToDatabase();
  const lease = await Lease.findById(id).lean();
  if (!lease) {
    return NextResponse.json({ error: "Lease not found" }, { status: 404 });
  }

  const authError = await requirePermission(request, "lease:manage", { resource: lease });
  if (authError) return authError;

  const referenced = await Invoice.exists({ leaseId: id });
  if (referenced) {
    return NextResponse.json(
      { error: "Lease is referenced by invoices and cannot be deleted" },
      { status: 409 },
    );
  }

  await asSoftDeleteModel(Lease).softDeleteById(id);
  await recordLeaseAudit(
    request,
    await auditActorFrom(request),
    "lease.deleted",
    lease,
    lease,
    null,
  );

  return NextResponse.json({ message: "Lease deleted" });
}
