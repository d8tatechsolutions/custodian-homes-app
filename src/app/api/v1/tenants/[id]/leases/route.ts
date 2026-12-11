import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { auditActorFrom } from "@/lib/audit-actor";
import { auditRequest, recordAudit } from "@/lib/audit-records";
import { LEASE_FREQUENCIES } from "@/lib/billing-cycle";
import { currencyOf } from "@/lib/currency";
import { currentPeriod, PERIOD_REGEX } from "@/lib/invoicing";
import { LeaseFrequencyError, setLeaseFrequency } from "@/lib/lease-frequency";
import { LeaseTermError, setLeaseTerm } from "@/lib/lease-renewals";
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
  currency?: string;
  startDate: Date;
  endDate?: Date | null;
  status: string;
  rentChanges?: RentChangeLike[];
  frequency?: string;
  billingFrom?: string;
  renewals?: Array<{
    _id?: unknown;
    previousEndDate?: Date | null;
    newEndDate?: Date | null;
    createdAt?: Date | null;
  }>;
}

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);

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
    .select(
      "_id propertyId unitId rentAmount currency startDate endDate status rentChanges renewals frequency billingFrom",
    )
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
        currency: currencyOf(lease.currency),
        startDate: iso(lease.startDate),
        endDate: iso(lease.endDate),
        rentNoticeDays: noticeDays,
        earliestPeriod: earliestRentChangePeriod(now, noticeDays),
        rentChanges: rentChangeViews(lease),
        frequency: lease.frequency ?? "monthly",
        renewals: [...(lease.renewals ?? [])].reverse().map((r) => ({
          id: String(r._id ?? ""),
          previousEndDate: iso(r.previousEndDate),
          newEndDate: iso(r.newEndDate),
          createdAt: iso(r.createdAt),
        })),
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
  z.object({
    action: z.literal("set-frequency"),
    leaseId: objectId,
    frequency: z.enum(LEASE_FREQUENCIES),
  }),
  z.object({
    action: z.literal("set-term"),
    leaseId: objectId,
    // "YYYY-MM-DD", or null to run month to month.
    endDate: z.union([z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the end date")]),
  }),
]);

const AUDIT_ACTION = {
  "change-rent": "lease.rent_change_scheduled",
  "cancel-rent-change": "lease.rent_change_cancelled",
  "set-term": "lease.term_set",
  "set-frequency": "lease.frequency_set",
} as const;

/** Owner and property manager only (checked in `lib/rent-changes` and `lib/lease-renewals`). */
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
    .select("propertyId unitId rentAmount endDate")
    .lean()) as {
    propertyId?: string;
    unitId?: string;
    rentAmount?: number;
    endDate?: Date | null;
  } | null;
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
    } else if (body.action === "cancel-rent-change") {
      await cancelRentChange({ leaseId: body.leaseId, changeId: body.changeId, actor });
    } else if (body.action === "set-frequency") {
      result = await setLeaseFrequency({
        leaseId: body.leaseId,
        actor,
        frequency: body.frequency,
      });
    } else {
      result = await setLeaseTerm({
        leaseId: body.leaseId,
        actor,
        endDate: body.endDate ? new Date(`${body.endDate}T00:00:00.000Z`) : null,
      });
    }
  } catch (error) {
    if (error instanceof RentChangeError) {
      return NextResponse.json(
        { error: error.message, ...error.details },
        { status: error.status },
      );
    }
    if (error instanceof LeaseTermError || error instanceof LeaseFrequencyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
  await recordAudit({
    actor,
    action: AUDIT_ACTION[body.action],
    entityType: "lease",
    entityId: body.leaseId,
    scope: { propertyId: before.propertyId ?? "", unitId: before.unitId ?? "" },
    before:
      body.action === "set-term"
        ? { endDate: iso(before.endDate) }
        : { rentAmount: before.rentAmount ?? 0 },
    after:
      body.action === "cancel-rent-change"
        ? { cancelledChangeId: body.changeId }
        : { ...(result as Record<string, unknown>) },
    request: auditRequest(request),
  });
  return NextResponse.json({ data: result ?? { ok: true } });
}
