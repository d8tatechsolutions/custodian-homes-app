import { billingCurrency } from "@/lib/billing-currency";
import { currencyOf, inCurrency } from "@/lib/currency";
import { type LedgerActor, outstandingFor, payOpenInvoicesFrom } from "@/lib/invoice-payments";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { isUploadedFileUrl } from "@/lib/upload-rules";
import { type DEDUCTION_KINDS, Deposit } from "@/models/Deposit";
import { ManagerAppointment } from "@/models/ManagerAppointment";
import { Tenant } from "@/models/Tenant";

/**
 * Deposits at move-out (client decisions DEP-1..DEP-3, 2026-12-03):
 * - a deposit paid outside the platform can be recorded by hand;
 * - the owner or property manager lists deductions (damage needs photos);
 *   the tenant sees them with the photos and has 7 days to dispute;
 * - settling takes unpaid rent out of the deposit first (paying the open
 *   invoices), then the deductions, and records the rest refunded. A debt the
 *   deposit could not cover stays on the tenant's invoices.
 * Nothing is paid through the platform; these are the records.
 */

export class DepositError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "DepositError";
  }
}

export const DISPUTE_DAYS = 7;
const DAY_MS = 86_400_000;
const MONEY = (value: number) => Math.round(value * 100) / 100;

export interface DeductionInput {
  kind: (typeof DEDUCTION_KINDS)[number];
  amount: number;
  description: string;
  photos?: string[];
}

interface DepositRow {
  _id: unknown;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  amount: number;
  paidAmount: number;
  /** Missing on deposits from before currencies: KES. */
  currency?: string;
  status: string;
  deductions?: DeductionInput[];
  disputeUntil?: Date | null;
}

function requireOwnerSide(actor: LedgerActor) {
  if (actor.role !== "admin" && actor.role !== "system-admin") {
    throw new DepositError("Only the owner or the property manager can do this", 403);
  }
}

async function load(id: string): Promise<DepositRow> {
  await connectToDatabase();
  const row = (await Deposit.findById(id).lean()) as DepositRow | null;
  if (!row) throw new DepositError("Deposit not found", 404);
  return row;
}

async function tenantAccount(tenantId: string): Promise<string> {
  const row = (await Tenant.findById(tenantId).select("userId").lean()) as {
    userId?: string;
  } | null;
  return row?.userId ?? "";
}

/** Where the person reads their deposit: tenants and members each have a payments page. */
async function paymentsLink(userId: string): Promise<string> {
  const { User } = await import("@/models/User");
  const user = (await User.findById(userId).select("role").lean()) as { role?: string } | null;
  return user?.role === "member" ? "/dashboard/member/payments" : "/dashboard/tenant/payments";
}

async function ownerSide(row: { ownerId: string; propertyId: string }): Promise<string[]> {
  const manager = (await ManagerAppointment.findOne({
    propertyId: row.propertyId,
    status: "active",
  })
    .select("managerUserId")
    .lean()) as { managerUserId?: string } | null;
  return [...new Set([row.ownerId, manager?.managerUserId ?? ""].filter(Boolean))];
}

/** DEP-1: a deposit the tenant paid outside the platform, recorded by hand. */
export async function recordDepositPaid(input: {
  tenant: { _id: unknown; ownerId: string; propertyId: string };
  actor: LedgerActor;
  amount: number;
  paidOn: Date;
  unitId?: string;
}): Promise<{ id: string }> {
  requireOwnerSide(input.actor);
  if (!(input.amount > 0)) throw new DepositError("Enter the amount", 400);
  if (input.paidOn.getTime() > Date.now() + 60_000) {
    throw new DepositError("The date can't be in the future", 400);
  }
  await connectToDatabase();
  const created = (await Deposit.create({
    tenantId: String(input.tenant._id),
    propertyId: input.tenant.propertyId,
    ownerId: input.tenant.ownerId,
    unitId: input.unitId ?? "",
    amount: MONEY(input.amount),
    // In the property's currency (client decision 2026-12-11).
    currency: await billingCurrency({ propertyId: input.tenant.propertyId }),
    paidAmount: MONEY(input.amount),
    paidAt: input.paidOn,
    status: "held",
    recordedByUserId: input.actor.userId,
  })) as { _id: unknown };
  return { id: String(created._id) };
}

export function checkDeductions(deductions: DeductionInput[]): string | null {
  for (const d of deductions) {
    if (!(d.amount > 0)) return "Every deduction needs an amount";
    if (!d.description.trim()) return "Say what each deduction is for";
    if (d.kind === "damage" && (d.photos ?? []).length === 0) {
      return "Damage needs at least one photo";
    }
    for (const photo of d.photos ?? []) {
      if (!isUploadedFileUrl(photo)) return "Photos must be uploaded through the app";
    }
  }
  return null;
}

/**
 * DEP-2: the owner or manager lists what comes out of the deposit. The tenant
 * is told and has 7 days to dispute. Can be changed while not settled; each
 * change gives the tenant 7 days again.
 */
export async function proposeDeductions(input: {
  id: string;
  actor: LedgerActor;
  deductions: DeductionInput[];
}): Promise<void> {
  requireOwnerSide(input.actor);
  const row = await load(input.id);
  if (!["held", "proposed", "disputed"].includes(row.status)) {
    throw new DepositError("This deposit can't be changed now", 409);
  }
  // Unpaid rent is not typed in: it is what the tenant owes now, shown as its
  // own line so they see it (decision DEP-3).
  const typed = input.deductions.filter((d) => d.kind !== "unpaid_rent");
  const problem = checkDeductions(typed);
  if (problem) throw new DepositError(problem, 400);
  const owed = MONEY(
    Math.min(await outstandingFor(row.tenantId, row.currency ?? "KES"), row.paidAmount),
  );
  const deductions: DeductionInput[] = [
    ...typed,
    ...(owed > 0
      ? [
          {
            kind: "unpaid_rent" as const,
            amount: owed,
            description: "Unpaid rent and charges",
            photos: [],
          },
        ]
      : []),
  ];
  const total = MONEY(deductions.reduce((sum, d) => sum + d.amount, 0));
  if (total > row.paidAmount + 0.001) {
    throw new DepositError("The deductions are more than the deposit paid", 400);
  }
  const now = new Date();
  const disputeUntil = new Date(now.getTime() + DISPUTE_DAYS * DAY_MS);
  const result = await Deposit.updateOne(
    { _id: row._id, status: row.status },
    {
      $set: {
        status: "proposed",
        deductions: deductions.map((d) => ({
          kind: d.kind,
          amount: MONEY(d.amount),
          description: d.description.trim(),
          photos: d.photos ?? [],
        })),
        proposedAt: now,
        proposedByUserId: input.actor.userId,
        disputeUntil,
        disputeReason: "",
        disputedAt: null,
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new DepositError("The deposit changed. Try again.", 409);
  const userId = await tenantAccount(row.tenantId);
  if (userId) {
    const amount = total.toLocaleString("en-KE");
    const until = disputeUntil.toISOString().slice(0, 10);
    await notifyUser(userId, {
      type: "deposit:deductions",
      title: "Deposit deductions",
      body: `${currencyOf(row.currency)} ${amount} is to come out of your deposit. See what for and the photos; you can dispute it until ${until}.`,
      localize: (t) => ({
        title: t("Deposit deductions"),
        body: inCurrency(
          t(
            "KES {amount} is to come out of your deposit. See what for and the photos; you can dispute it until {date}.",
            { amount, date: until },
          ),
          row.currency,
        ),
      }),
      data: { eventId: `${input.id}:${now.getTime()}:proposed` },
      link: await paymentsLink(userId),
      channels: ["in-app", "email"],
    });
  }
}

/** DEP-2: the tenant disputes the deductions within 7 days. */
export async function disputeDeductions(input: {
  id: string;
  tenantUserId: string;
  reason: string;
}): Promise<void> {
  const row = await load(input.id);
  const tenant = (await Tenant.findById(row.tenantId).select("userId").lean()) as {
    userId?: string;
  } | null;
  if (!tenant?.userId || tenant.userId !== input.tenantUserId) {
    throw new DepositError("Deposit not found", 404);
  }
  if (row.status !== "proposed") throw new DepositError("There is nothing to dispute now", 409);
  if (row.disputeUntil && new Date(row.disputeUntil).getTime() < Date.now()) {
    throw new DepositError("The 7 days to dispute have passed", 409);
  }
  const result = await Deposit.updateOne(
    { _id: row._id, status: "proposed" },
    { $set: { status: "disputed", disputeReason: input.reason, disputedAt: new Date() } },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new DepositError("There is nothing to dispute now", 409);
  for (const recipient of await ownerSide(row)) {
    await notifyUser(recipient, {
      type: "deposit:deductions",
      title: "Deposit deductions disputed",
      body: `The tenant disputed the deductions: ${input.reason}`,
      localize: (t) => ({
        title: t("Deposit deductions disputed"),
        body: `${t("The tenant disputed the deductions:")} ${input.reason}`,
      }),
      data: { eventId: `${input.id}:disputed:${Date.now()}` },
      channels: ["in-app", "email"],
    });
  }
}

/**
 * DEP-2/DEP-3: the owner or manager settles the deposit once the tenant had
 * their 7 days (or after deciding a dispute). Unpaid rent is paid out of it
 * first, then the other deductions; the rest is recorded as refunded.
 */
export async function settleDeposit(input: {
  id: string;
  actor: LedgerActor;
  refundMethod: string;
  refundReference?: string;
  now?: Date;
}): Promise<{ debtCovered: number; deducted: number; refunded: number; stillOwed: number }> {
  requireOwnerSide(input.actor);
  const now = input.now ?? new Date();
  const row = await load(input.id);
  if (row.status === "proposed" && row.disputeUntil && new Date(row.disputeUntil) > now) {
    throw new DepositError("The tenant still has time to dispute the deductions", 409);
  }
  if (!["held", "proposed", "disputed"].includes(row.status)) {
    throw new DepositError("This deposit is already settled", 409);
  }
  // Claim it so it is settled once.
  const claimed = await Deposit.updateOne(
    { _id: row._id, status: row.status },
    { $set: { status: "settled", settledAt: now, settledByUserId: input.actor.userId } },
  );
  if ((claimed?.modifiedCount ?? 0) === 0)
    throw new DepositError("This deposit is already settled", 409);

  const deductions = row.deductions ?? [];
  const otherDeductions = MONEY(
    deductions.filter((d) => d.kind !== "unpaid_rent").reduce((s, d) => s + d.amount, 0),
  );
  // Unpaid rent comes out first, as it stands today: it pays the tenant's open
  // invoices (decision DEP-3). What the deposit can't cover stays owed.
  const owedNow = await outstandingFor(row.tenantId, row.currency ?? "KES");
  const forRent = MONEY(Math.min(owedNow, row.paidAmount));
  const { used } =
    forRent > 0
      ? await payOpenInvoicesFrom({
          tenantId: row.tenantId,
          amount: forRent,
          method: "Other",
          reference: "Taken from the deposit",
          actor: input.actor,
          currency: row.currency ?? "KES",
        })
      : { used: 0 };
  const deducted = MONEY(Math.min(row.paidAmount - used, otherDeductions));
  const refunded = MONEY(Math.max(0, row.paidAmount - used - deducted));
  await Deposit.updateOne(
    { _id: row._id },
    {
      $set: {
        debtCovered: used,
        refundedAmount: refunded,
        refundMethod: refunded > 0 ? input.refundMethod : "",
        refundReference: refunded > 0 ? (input.refundReference ?? "") : "",
      },
    },
  );
  const stillOwed = await outstandingFor(row.tenantId, row.currency ?? "KES");
  const userId = await tenantAccount(row.tenantId);
  if (userId) {
    const amount = refunded.toLocaleString("en-KE");
    await notifyUser(userId, {
      type: "deposit:deductions",
      title: "Deposit settled",
      body: `Your deposit is settled. ${currencyOf(row.currency)} ${amount} is refunded to you.`,
      localize: (t) => ({
        title: t("Deposit settled"),
        body: inCurrency(
          t("Your deposit is settled. KES {amount} is refunded to you.", { amount }),
          row.currency,
        ),
      }),
      data: { eventId: `${input.id}:settled` },
      link: await paymentsLink(userId),
      channels: ["in-app", "email"],
    });
  }
  return { debtCovered: used, deducted, refunded, stillOwed };
}

/** A tenant's deposits, newest first (staff and the tenant themselves). */
export async function depositsFor(tenantIds: string[]) {
  await connectToDatabase();
  const rows = (await Deposit.find({ tenantId: { $in: tenantIds } })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean()) as (DepositRow & {
    unitId?: string;
    paidAt?: Date | null;
    disputeReason?: string;
    debtCovered?: number;
    refundedAmount?: number;
    settledAt?: Date | null;
    createdAt?: Date;
  })[];
  return rows.map((r) => ({
    id: String(r._id),
    tenantId: r.tenantId,
    amount: r.amount,
    currency: currencyOf(r.currency),
    paidAmount: r.paidAmount,
    status: r.status,
    deductions: (r.deductions ?? []).map((d) => ({
      kind: d.kind,
      amount: d.amount,
      description: d.description,
      photos: d.photos ?? [],
    })),
    disputeUntil: r.disputeUntil ? new Date(r.disputeUntil).toISOString() : null,
    disputeReason: r.disputeReason ?? "",
    debtCovered: r.debtCovered ?? 0,
    refundedAmount: r.refundedAmount ?? 0,
    paidAt: r.paidAt ? new Date(r.paidAt).toISOString() : null,
    settledAt: r.settledAt ? new Date(r.settledAt).toISOString() : null,
  }));
}
