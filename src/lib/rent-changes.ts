import { codeAmount } from "@/lib/currency";
import type { LedgerActor } from "@/lib/invoice-payments";
import { currentPeriod, PERIOD_REGEX, periodRange } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { billingFor } from "@/lib/property-billing";
import {
  earliestRentChangePeriod,
  type RentChangeLike,
  type RentChangeView,
  rentChangeViews,
  rentForPeriod,
  scheduledChange,
} from "@/lib/rent-period";
import { Lease } from "@/models/Lease";
import { Property } from "@/models/Property";
import { Tenant } from "@/models/Tenant";

/**
 * Rent changes (client decision TEN-2, 2026-12-03): only the owner or the
 * property manager changes a tenant's rent, from a month at least the
 * property's notice (`rentNoticeDays`, default 30) away. The tenant is told at
 * once; the change and every earlier one stay on the lease as history. One
 * change waits at a time: cancel it to set another.
 *
 * Invoices use `rentForPeriod`, so a month is billed at the right rent even if
 * the daily step that moves `Lease.rentAmount` forward has not run yet.
 */

export class RentChangeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "RentChangeError";
  }
}

const MONEY = (value: number) => Math.round(value * 100) / 100;

interface LeaseRow {
  _id: unknown;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  rentAmount: number;
  currency?: string;
  status: string;
  startDate: Date;
  endDate?: Date | null;
  rentChanges?: RentChangeLike[];
}

function requireOwnerSide(actor: LedgerActor) {
  if (actor.role !== "admin" && actor.role !== "system-admin") {
    throw new RentChangeError("Only the owner or the property manager can change the rent", 403);
  }
}

async function loadLease(id: string): Promise<LeaseRow> {
  await connectToDatabase();
  const lease = (await Lease.findOne({ _id: id, deletedAt: null })
    .select("tenantId propertyId ownerId rentAmount currency status startDate endDate rentChanges")
    .lean()) as LeaseRow | null;
  if (!lease) throw new RentChangeError("Lease not found", 404);
  return lease;
}

export async function rentNoticeDaysFor(propertyId: string): Promise<number> {
  const property = (await Property.findById(propertyId).select("billing").lean()) as {
    billing?: unknown;
  } | null;
  return billingFor(property as never).rentNoticeDays;
}

async function tellTenant(
  lease: LeaseRow,
  message: { title: string; body: string; params: Record<string, string> },
  eventId: string,
) {
  const tenant = (await Tenant.findById(lease.tenantId).select("userId").lean()) as {
    userId?: string;
  } | null;
  if (!tenant?.userId) return;
  let body = message.body;
  for (const [key, value] of Object.entries(message.params)) {
    body = body.replace(`{${key}}`, value);
  }
  await notifyUser(tenant.userId, {
    type: "lease:rent-change",
    title: message.title,
    body,
    localize: (t) => ({ title: t(message.title), body: t(message.body, message.params) }),
    data: { eventId },
    link: "/dashboard/tenant/payments",
    channels: ["in-app", "email"],
  });
}

const monthStart = (period: string) => periodRange(period).start.toISOString().slice(0, 10);

/** TEN-2: set a new rent from a month at least the notice away. */
export async function scheduleRentChange(input: {
  leaseId: string;
  actor: LedgerActor;
  toAmount: number;
  effectivePeriod: string;
  reason?: string;
  now?: Date;
}): Promise<RentChangeView> {
  requireOwnerSide(input.actor);
  const now = input.now ?? new Date();
  const toAmount = MONEY(input.toAmount);
  if (!(toAmount > 0)) throw new RentChangeError("Enter the new rent", 400);
  if (!PERIOD_REGEX.test(input.effectivePeriod)) {
    throw new RentChangeError("Choose the month the new rent starts", 400);
  }
  const lease = await loadLease(input.leaseId);
  if (lease.status !== "active") {
    throw new RentChangeError("Only an active lease can have its rent changed", 409);
  }
  if (scheduledChange(lease)) {
    throw new RentChangeError("A rent change is already waiting. Cancel it first.", 409);
  }
  const noticeDays = await rentNoticeDaysFor(lease.propertyId);
  const earliest = earliestRentChangePeriod(now, noticeDays);
  if (input.effectivePeriod < earliest) {
    throw new RentChangeError("The new rent can only start after the notice period", 400, {
      noticeDays,
      earliestPeriod: earliest,
    });
  }
  const start = periodRange(input.effectivePeriod).start;
  if (lease.endDate && start.getTime() > new Date(lease.endDate).getTime()) {
    throw new RentChangeError("The lease ends before then", 400);
  }
  const fromAmount = rentForPeriod(lease, input.effectivePeriod);
  if (fromAmount === toAmount) throw new RentChangeError("That is the rent already", 400);

  const change = {
    fromAmount,
    toAmount,
    effectivePeriod: input.effectivePeriod,
    reason: (input.reason ?? "").trim().slice(0, 500),
    status: "scheduled" as const,
    byUserId: input.actor.userId,
  };
  // Only when no other change is waiting: two people saving at once get one.
  const result = await Lease.updateOne(
    { _id: input.leaseId, status: "active", "rentChanges.status": { $ne: "scheduled" } },
    { $push: { rentChanges: change } },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new RentChangeError("A rent change is already waiting. Cancel it first.", 409);
  }
  const saved = scheduledChange(await loadLease(input.leaseId));
  await tellTenant(
    lease,
    {
      title: "Your rent is changing",
      body: "Your rent changes from {from} to {to} a month, starting {date}.",
      params: {
        from: codeAmount(fromAmount, lease.currency),
        to: codeAmount(toAmount, lease.currency),
        date: monthStart(input.effectivePeriod),
      },
    },
    `${input.leaseId}:rent:${input.effectivePeriod}:${now.getTime()}`,
  );
  const [view] = rentChangeViews({ rentChanges: saved ? [saved] : [] });
  return view;
}

/** TEN-2: withdraw a change that has not started yet. The tenant is told. */
export async function cancelRentChange(input: {
  leaseId: string;
  changeId: string;
  actor: LedgerActor;
  now?: Date;
}): Promise<void> {
  requireOwnerSide(input.actor);
  const now = input.now ?? new Date();
  const lease = await loadLease(input.leaseId);
  const change = (lease.rentChanges ?? []).find((c) => String(c._id) === input.changeId);
  if (!change) throw new RentChangeError("Rent change not found", 404);
  if (change.status !== "scheduled") {
    throw new RentChangeError("Only a change that has not started can be cancelled", 409);
  }
  const result = await Lease.updateOne(
    {
      _id: input.leaseId,
      rentChanges: { $elemMatch: { _id: change._id, status: "scheduled" } },
    },
    {
      $set: {
        "rentChanges.$.status": "cancelled",
        "rentChanges.$.cancelledAt": now,
        "rentChanges.$.cancelledByUserId": input.actor.userId,
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new RentChangeError("Only a change that has not started can be cancelled", 409);
  }
  await tellTenant(
    lease,
    {
      title: "Rent change cancelled",
      body: "The change to {to} a month from {date} is cancelled. Your rent stays {from}.",
      params: {
        to: codeAmount(change.toAmount, lease.currency),
        date: monthStart(change.effectivePeriod),
        from: codeAmount(change.fromAmount, lease.currency),
      },
    },
    `${input.leaseId}:rent-cancel:${String(change._id)}`,
  );
}

/**
 * Daily: a change whose month has started becomes the lease's rent. Safe to
 * run again: each change is moved from scheduled to applied once.
 */
export async function applyDueRentChanges(now: Date = new Date()): Promise<{ applied: number }> {
  await connectToDatabase();
  const period = currentPeriod(now);
  const leases = (await Lease.find({
    rentChanges: { $elemMatch: { status: "scheduled", effectivePeriod: { $lte: period } } },
  })
    .select("_id rentChanges")
    .limit(500)
    .lean()) as Array<{ _id: unknown; rentChanges?: RentChangeLike[] }>;
  let applied = 0;
  for (const lease of leases) {
    const due = (lease.rentChanges ?? []).filter(
      (c) => c.status === "scheduled" && c.effectivePeriod <= period,
    );
    for (const change of due) {
      const result = await Lease.updateOne(
        { _id: lease._id, rentChanges: { $elemMatch: { _id: change._id, status: "scheduled" } } },
        {
          $set: {
            rentAmount: change.toAmount,
            "rentChanges.$.status": "applied",
            "rentChanges.$.appliedAt": now,
          },
        },
      );
      applied += result?.modifiedCount ?? 0;
    }
  }
  return { applied };
}
