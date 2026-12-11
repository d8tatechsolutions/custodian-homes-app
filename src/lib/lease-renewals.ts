import type { LedgerActor } from "@/lib/invoice-payments";
import { activeAppointmentFor } from "@/lib/manager-appointments";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { Lease } from "@/models/Lease";
import { Tenant } from "@/models/Tenant";

/**
 * Lease terms and renewal (client decision TEN-3, 2026-12-03). The owner or
 * property manager sets when a lease ends, renews it to a later date, or lets
 * it run month to month. They are reminded 60 days before the end, and again
 * on the day it ends if nothing was done: after the end date no rent invoices
 * are made for the lease.
 */

export class LeaseTermError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "LeaseTermError";
  }
}

const DAY_MS = 86_400_000;
export const RENEWAL_REMINDER_DAYS = 60;
const MAX_TERM_YEARS = 10;

interface LeaseRow {
  _id: unknown;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  status: string;
  startDate: Date;
  endDate?: Date | null;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

function requireOwnerSide(actor: LedgerActor) {
  if (actor.role !== "admin" && actor.role !== "system-admin") {
    throw new LeaseTermError(
      "Only the owner or the property manager can change the lease term",
      403,
    );
  }
}

async function tenantOf(tenantId: string) {
  return (await Tenant.findById(tenantId).select("name userId").lean()) as {
    name?: string;
    userId?: string;
  } | null;
}

async function ownerSide(lease: { ownerId: string; propertyId: string }): Promise<string[]> {
  const appointment = await activeAppointmentFor(lease.propertyId);
  return [...new Set([lease.ownerId, appointment?.managerUserId ?? ""].filter(Boolean))];
}

/**
 * TEN-3: set the date a lease ends, renew it to a later date, or (`null`) let
 * it run month to month. A term is never shortened here: a tenant leaving
 * early goes through a move-out request or Vacate.
 */
export async function setLeaseTerm(input: {
  leaseId: string;
  actor: LedgerActor;
  endDate: Date | null;
  now?: Date;
}): Promise<{ endDate: string | null }> {
  requireOwnerSide(input.actor);
  const now = input.now ?? new Date();
  await connectToDatabase();
  const lease = (await Lease.findOne({ _id: input.leaseId, deletedAt: null })
    .select("tenantId propertyId ownerId status startDate endDate")
    .lean()) as LeaseRow | null;
  if (!lease) throw new LeaseTermError("Lease not found", 404);
  if (lease.status !== "active") {
    throw new LeaseTermError("Only an active lease can be renewed", 409);
  }
  const oldEnd = lease.endDate ? new Date(lease.endDate) : null;
  const newEnd = input.endDate;
  if (newEnd) {
    if (Number.isNaN(newEnd.getTime())) throw new LeaseTermError("Choose the end date", 400);
    if (day(newEnd) <= day(now))
      throw new LeaseTermError("The end date must be in the future", 400);
    if (newEnd.getTime() <= new Date(lease.startDate).getTime()) {
      throw new LeaseTermError("The end date must be after the lease starts", 400);
    }
    if (oldEnd && day(newEnd) <= day(oldEnd)) {
      throw new LeaseTermError("A renewal must end after the current end date", 400);
    }
    if (newEnd.getTime() > now.getTime() + MAX_TERM_YEARS * 366 * DAY_MS) {
      throw new LeaseTermError("A term can be at most 10 years", 400);
    }
  } else if (!oldEnd) {
    throw new LeaseTermError("The lease already runs month to month", 400);
  }

  // Only if the term is still what was read: two saves at once get one.
  const result = await Lease.updateOne(
    { _id: input.leaseId, status: "active", endDate: oldEnd },
    {
      $set: { endDate: newEnd },
      $push: {
        renewals: { previousEndDate: oldEnd, newEndDate: newEnd, byUserId: input.actor.userId },
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new LeaseTermError("The lease changed. Try again.", 409);
  }

  const tenant = await tenantOf(lease.tenantId);
  if (tenant?.userId) {
    const title = oldEnd ? "Lease renewed" : "Lease term set";
    const message = newEnd
      ? { body: "Your lease now runs until {date}.", params: { date: day(newEnd) } }
      : { body: "Your lease now continues month to month.", params: {} as Record<string, string> };
    await notifyUser(tenant.userId, {
      type: "lease:renewal",
      title,
      body: message.body.replace("{date}", message.params.date ?? ""),
      localize: (t) => ({ title: t(title), body: t(message.body, message.params) }),
      data: { eventId: `${input.leaseId}:term:${newEnd ? day(newEnd) : "open"}:${now.getTime()}` },
      link: "/dashboard/tenant/payments",
      channels: ["in-app", "email"],
    });
  }
  return { endDate: newEnd ? newEnd.toISOString() : null };
}

/**
 * Daily (TEN-3): the owner side is reminded once, 60 days before a lease ends,
 * and once more on the day it ends if it was not renewed. Each reminder is
 * claimed on the lease first, so a second run sends nothing.
 */
export async function runLeaseRenewalReminders(
  now: Date = new Date(),
): Promise<{ upcoming: number; ended: number }> {
  await connectToDatabase();
  const todayStart = new Date(`${day(now)}T00:00:00.000Z`);
  let upcoming = 0;
  let ended = 0;

  const soon = (await Lease.find({
    status: "active",
    deletedAt: null,
    endDate: { $gte: todayStart, $lte: new Date(now.getTime() + RENEWAL_REMINDER_DAYS * DAY_MS) },
    $expr: { $ne: ["$renewalReminderFor", "$endDate"] },
  })
    .select("_id tenantId propertyId ownerId endDate")
    .limit(500)
    .lean()) as Array<LeaseRow & { endDate: Date }>;
  for (const lease of soon) {
    const claimed = await Lease.updateOne(
      { _id: lease._id, endDate: lease.endDate, renewalReminderFor: { $ne: lease.endDate } },
      { $set: { renewalReminderFor: lease.endDate } },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) continue;
    upcoming += 1;
    await remindOwnerSide(lease, "soon");
    await remindTenant(lease);
  }

  // Ended in the last week and not renewed: no more invoices are made for it.
  const over = (await Lease.find({
    status: "active",
    deletedAt: null,
    endDate: { $lt: todayStart, $gte: new Date(todayStart.getTime() - 7 * DAY_MS) },
    $expr: { $ne: ["$endReminderFor", "$endDate"] },
  })
    .select("_id tenantId propertyId ownerId endDate")
    .limit(500)
    .lean()) as Array<LeaseRow & { endDate: Date }>;
  for (const lease of over) {
    const claimed = await Lease.updateOne(
      { _id: lease._id, endDate: lease.endDate, endReminderFor: { $ne: lease.endDate } },
      { $set: { endReminderFor: lease.endDate } },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) continue;
    ended += 1;
    await remindOwnerSide(lease, "ended");
  }
  return { upcoming, ended };
}

/** The tenant hears about the same end date, once, with the owner side. */
async function remindTenant(lease: LeaseRow & { endDate: Date }) {
  const tenant = await tenantOf(lease.tenantId);
  if (!tenant?.userId) return;
  const title = "Your lease ends soon";
  const text = "Your lease ends on {date}. If you want to stay, ask your landlord to renew it.";
  const params = { date: day(new Date(lease.endDate)) };
  await notifyUser(tenant.userId, {
    type: "lease:renewal",
    title,
    body: text.replace("{date}", params.date),
    localize: (t) => ({ title: t(title), body: t(text, params) }),
    data: { eventId: `${String(lease._id)}:renewal:tenant:${params.date}` },
    link: "/dashboard/tenant/home",
    channels: ["in-app", "email"],
  });
}

async function remindOwnerSide(lease: LeaseRow & { endDate: Date }, kind: "soon" | "ended") {
  const tenant = await tenantOf(lease.tenantId);
  const params = { name: tenant?.name || "A tenant", date: day(new Date(lease.endDate)) };
  const message =
    kind === "soon"
      ? {
          title: "A lease ends soon",
          body: "The lease of {name} ends on {date}. Renew it, or let it end.",
        }
      : {
          title: "A lease has ended",
          body: "The lease of {name} ended on {date}. No more rent invoices are made for it: renew it, or vacate the unit.",
        };
  const body = message.body.replace("{name}", params.name).replace("{date}", params.date);
  for (const userId of await ownerSide(lease)) {
    await notifyUser(userId, {
      type: "lease:renewal",
      title: message.title,
      body,
      localize: (t) => ({ title: t(message.title), body: t(message.body, params) }),
      data: { eventId: `${String(lease._id)}:renewal:${kind}:${params.date}` },
      link: "/dashboard/admin/tenants",
      channels: ["in-app", "email"],
    });
  }
}
