import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { auditActorFrom } from "@/lib/audit-actor";
import { auditRequest, recordAudit } from "@/lib/audit-records";
import { currentPeriod, PERIOD_REGEX } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import {
  cancelRentChange,
  RentChangeError,
  rentNoticeDaysFor,
  scheduleRentChange,
} from "@/lib/rent-changes";
import {
  earliestRentChangePeriod,
  type RentChangeLike,
  rentChangeViews,
  rentForPeriod,
} from "@/lib/rent-period";
import { Lease } from "@/models/Lease";
import { Tenant } from "@/models/Tenant";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function loadTenant(request: NextRequest, id: string) {
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const gate = await requirePermission(request, "lease:manage");
  if (gate) return gate;
  await connectToDatabase();
  const tenant = (await Tenant.findOne({ _id: id, deletedAt: null })
    .select("_id ownerId propertyId")
    .lean()) as { _id: unknown; ownerId: string; propertyId: string } | null;
  if (!tenant) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const scoped = await requirePermission(request, "lease:manage", {
    resource: { ownerId: tenant.ownerId, propertyId: tenant.propertyId },
  });
  if (scoped) return scoped;
  return tenant;
}

interface LeaseRow {
  _id: unknown;
  propertyId: string;
  unitId?: string;
  rentAmount: number;
  startDate: Date;
  endDate?: Date | null;
  status: string;
  rentChanges?: RentChangeLike[];
}

/**
 * A tenant's active leases with their rent, the change waiting (if any) and
 * every earlier change (TEN-2). Includes the property's notice and the first
 * month a new rent may start.
 */
export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const tenant = await loadTenant(request, id);
  if (tenant instanceof NextResponse) return tenant;
  const leases = (await Lease.find({ tenantId: id, status: "active", deletedAt: null })
    .select("_id propertyId unitId rentAmount startDate endDate status rentChanges")
    .sort({ startDate: -1 })
    .limit(20)
    .lean()) as LeaseRow[];
  const now = new Date();
  const period = currentPeriod(now);
  const data = await Promise.all(
    leases.map(async (lease) => {
      const noticeDays = await rentNoticeDaysFor(lease.propertyId);
      return {
        id: String(lease._id),
        unitId: lease.unitId ?? "",
        rent: rentForPeriod(lease, period),
        startDate: lease.startDate ? new Date(lease.startDate).toISOString() : null,
        endDate: lease.endDate ? new Date(lease.endDate).toISOString() : null,
        rentNoticeDays: noticeDays,
        earliestPeriod: earliestRentChangePeriod(now, noticeDays),
        rentChanges: rentChangeViews(lease),
      };
    }),
  );
  return NextResponse.json({ data });
}

const objectId = z.string().refine(isValidObjectId, "Invalid id");
const actionInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("change-rent"),
    leaseId: objectId,
    amount: z.coerce.number().positive("Enter the new rent").max(100_000_000),
    effectivePeriod: z.string().regex(PERIOD_REGEX, "Choose the month the new rent starts"),
    reason: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal("cancel-rent-change"),
    leaseId: objectId,
    changeId: objectId,
  }),
]);

/** Owner and property manager only (checked in `lib/rent-changes`). */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  const tenant = await loadTenant(request, id);
  if (tenant instanceof NextResponse) return tenant;
  const parsed = actionInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  const body = parsed.data;
  // The lease must be this tenant's.
  const before = (await Lease.findOne({ _id: body.leaseId, tenantId: id, deletedAt: null })
    .select("propertyId unitId rentAmount")
    .lean()) as { propertyId?: string; unitId?: string; rentAmount?: number } | null;
  if (!before) return NextResponse.json({ error: "Lease not found" }, { status: 404 });
  const actor = await auditActorFrom(request);
  let result: unknown = null;
  try {
    if (body.action === "change-rent") {
      result = await scheduleRentChange({
        leaseId: body.leaseId,
        actor,
        toAmount: body.amount,
        effectivePeriod: body.effectivePeriod,
        reason: body.reason,
      });
    } else {
      await cancelRentChange({ leaseId: body.leaseId, changeId: body.changeId, actor });
    }
  } catch (error) {
    if (error instanceof RentChangeError) {
      return NextResponse.json(
        { error: error.message, ...error.details },
        { status: error.status },
      );
    }
    throw error;
  }
  await recordAudit({
    actor,
    action:
      body.action === "change-rent" ? "lease.rent_change_scheduled" : "lease.rent_change_cancelled",
    entityType: "lease",
    entityId: body.leaseId,
    scope: { propertyId: before.propertyId ?? "", unitId: before.unitId ?? "" },
    before: { rentAmount: before.rentAmount ?? 0 },
    after:
      body.action === "change-rent"
        ? { ...(result as Record<string, unknown>) }
        : { cancelledChangeId: body.changeId },
    request: auditRequest(request),
  });
  return NextResponse.json({ data: result ?? { ok: true } });
}
