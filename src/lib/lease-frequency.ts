import {
  addMonths,
  FREQUENCY_WORD,
  LEASE_FREQUENCIES,
  type LeaseFrequency,
  periodOf,
} from "@/lib/billing-cycle";
import type { LedgerActor } from "@/lib/invoice-payments";
import { currentPeriod } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { Invoice } from "@/models/Invoice";
import { Lease } from "@/models/Lease";
import { Tenant } from "@/models/Tenant";

/**
 * INV-8: the owner or property manager changes how often a lease is billed.
 * The new cycle starts with the first month no invoice has covered yet, so a
 * month is never billed twice (a quarter paid ahead stays paid).
 */

export class LeaseFrequencyError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "LeaseFrequencyError";
  }
}

export async function setLeaseFrequency(input: {
  leaseId: string;
  actor: LedgerActor;
  frequency: LeaseFrequency;
  now?: Date;
}): Promise<{ frequency: LeaseFrequency; billingFrom: string }> {
  if (input.actor.role !== "admin" && input.actor.role !== "system-admin") {
    throw new LeaseFrequencyError(
      "Only the owner or the property manager can change how rent is billed",
      403,
    );
  }
  if (!(LEASE_FREQUENCIES as readonly string[]).includes(input.frequency)) {
    throw new LeaseFrequencyError("Choose how often rent is billed", 400);
  }
  const now = input.now ?? new Date();
  await connectToDatabase();
  const lease = (await Lease.findOne({ _id: input.leaseId, deletedAt: null })
    .select("_id tenantId status frequency startDate")
    .lean()) as {
    _id: unknown;
    tenantId: string;
    status: string;
    frequency?: string;
    startDate: Date;
  } | null;
  if (!lease) throw new LeaseFrequencyError("Lease not found", 404);
  if (lease.status !== "active") {
    throw new LeaseFrequencyError("Only an active lease can be changed", 409);
  }
  const old = lease.frequency ?? "monthly";
  if (old === input.frequency)
    throw new LeaseFrequencyError("Rent is already billed that way", 400);

  // The first month no issued invoice of this lease covers yet.
  const last = (await Invoice.findOne({
    leaseId: input.leaseId,
    invoiceNumber: { $gt: "" },
    status: { $ne: "void" },
    deletedAt: null,
  })
    .sort({ period: -1 })
    .select("period months")
    .lean()) as { period: string; months?: number } | null;
  const coveredTo = last ? addMonths(last.period, Math.max(1, last.months ?? 1)) : "";
  const candidates = [currentPeriod(now), periodOf(lease.startDate), coveredTo].filter(Boolean);
  const billingFrom = candidates.sort().at(-1) as string;

  const result = await Lease.updateOne(
    {
      _id: input.leaseId,
      status: "active",
      frequency: lease.frequency ?? { $in: ["monthly", null] },
    },
    { $set: { frequency: input.frequency, billingFrom } },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new LeaseFrequencyError("The lease changed. Try again.", 409);
  }

  const tenant = (await Tenant.findById(lease.tenantId).select("userId").lean()) as {
    userId?: string;
  } | null;
  if (tenant?.userId) {
    const body = "Your rent is now billed: {how}, starting {month}.";
    const how = FREQUENCY_WORD[input.frequency];
    await notifyUser(tenant.userId, {
      type: "lease:rent-change",
      title: "How your rent is billed",
      body: body.replace("{how}", how).replace("{month}", billingFrom),
      localize: (t) => ({
        title: t("How your rent is billed"),
        body: t(body, { how: t(how), month: billingFrom }),
      }),
      data: { eventId: `${input.leaseId}:frequency:${input.frequency}:${now.getTime()}` },
      link: "/dashboard/tenant/payments",
      channels: ["in-app", "email"],
    });
  }
  return { frequency: input.frequency, billingFrom };
}
