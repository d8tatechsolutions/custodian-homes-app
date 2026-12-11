import { ownsOrManages } from "@/lib/commission";
import { codeAmount } from "@/lib/currency";
import type { LedgerActor } from "@/lib/invoice-payments";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { CommissionAccrual } from "@/models/CommissionAccrual";
import { Lease } from "@/models/Lease";
import { Property } from "@/models/Property";

/**
 * Broker commission on rent (client decisions BRK-1, BRK-3, 2026-12-03).
 * - BRK-3: commission falls due once the tenant has paid (the accrual is made
 *   then). The owner or property manager pays it outside the platform and
 *   marks it paid with a reference; the broker confirms it arrived, or
 *   disputes it.
 * - BRK-1: if the tenant leaves within 3 months, the commission is taken back
 *   automatically: cancelled if not paid yet, otherwise recorded as owed back
 *   by the broker. The system administrator can restore it (override).
 */

export class CommissionSettlementError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "CommissionSettlementError";
  }
}

const DAY_MS = 86_400_000;
export const CLAWBACK_IF_LEFT_WITHIN_DAYS = 90;
const money = (row: { netMinor?: number; currency?: string }) =>
  codeAmount(Math.abs(row.netMinor ?? 0) / 100, row.currency);

interface AccrualRow {
  _id: unknown;
  brokerUserId: string;
  propertyId?: string;
  leaseId?: string;
  invoiceId: string;
  kind: string;
  status: string;
  netMinor?: number;
  currency?: string;
  snapshot?: unknown;
  attributionId?: string;
  agreementId?: string;
  unitId?: string;
  brokerConfirmedAt?: Date | null;
  autoClawback?: boolean;
}

async function load(id: string): Promise<AccrualRow> {
  await connectToDatabase();
  const row = (await CommissionAccrual.findById(id).lean()) as AccrualRow | null;
  if (!row) throw new CommissionSettlementError("Commission not found", 404);
  return row;
}

async function ownerOf(propertyId: string): Promise<string> {
  const property = (await Property.findById(propertyId).select("ownerId").lean()) as {
    ownerId?: string;
  } | null;
  return property?.ownerId ?? "";
}

/** BRK-3: the owner or property manager paid the broker outside the platform. */
export async function markCommissionPaid(input: {
  accrualId: string;
  actor: LedgerActor;
  method: string;
  reference: string;
}): Promise<void> {
  const row = await load(input.accrualId);
  const allowed =
    input.actor.role === "system-admin" ||
    (input.actor.role === "admin" &&
      (await ownsOrManages(input.actor.userId, row.propertyId ?? "")));
  if (!allowed) throw new CommissionSettlementError("Commission not found", 404);
  if (row.kind === "clawback") {
    throw new CommissionSettlementError(
      "This is commission owed back, not owed to the broker",
      400,
    );
  }
  if (row.status !== "eligible" && row.status !== "approved") {
    throw new CommissionSettlementError(
      "Only commission that is due can be marked paid (the tenant must have paid first)",
      409,
    );
  }
  if (!input.reference.trim()) {
    throw new CommissionSettlementError("Add the payment reference", 400);
  }
  const now = new Date();
  const result = await CommissionAccrual.updateOne(
    { _id: row._id, status: { $in: ["eligible", "approved"] } },
    {
      $set: {
        status: "paid",
        paidAt: now,
        approvedByUserId: input.actor.userId,
        approvedAt: now,
        ownerPaidByUserId: input.actor.userId,
        ownerPaidMethod: input.method,
        ownerPaidReference: input.reference.trim(),
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new CommissionSettlementError("The commission changed. Try again.", 409);
  }
  const params = { amount: money(row), reference: input.reference.trim() };
  const body =
    "The owner marked {amount} commission as paid (reference {reference}). Confirm it arrived.";
  await notifyUser(row.brokerUserId, {
    type: "broker:commission",
    title: "Commission paid",
    body: body.replace("{amount}", params.amount).replace("{reference}", params.reference),
    localize: (t) => ({ title: t("Commission paid"), body: t(body, params) }),
    data: { eventId: `${input.accrualId}:owner-paid` },
    link: "/dashboard/broker/commissions",
    channels: ["in-app", "email"],
  });
}

/** BRK-3: the broker confirms the money arrived, or disputes it. */
export async function answerCommissionPayment(input: {
  accrualId: string;
  brokerUserId: string;
  answer: "confirm" | "dispute";
  reason?: string;
}): Promise<void> {
  const row = await load(input.accrualId);
  if (row.brokerUserId !== input.brokerUserId) {
    throw new CommissionSettlementError("Commission not found", 404);
  }
  if (row.status !== "paid" || row.brokerConfirmedAt) {
    throw new CommissionSettlementError("Nothing is waiting for your answer here", 409);
  }
  if (input.answer === "dispute" && (input.reason ?? "").trim().length < 5) {
    throw new CommissionSettlementError("Say what is wrong with the payment", 400);
  }
  const result = await CommissionAccrual.updateOne(
    { _id: row._id, status: "paid", brokerConfirmedAt: null },
    input.answer === "confirm"
      ? { $set: { brokerConfirmedAt: new Date() } }
      : { $set: { status: "disputed", disputeReason: (input.reason ?? "").trim().slice(0, 1000) } },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new CommissionSettlementError("Nothing is waiting for your answer here", 409);
  }
  if (input.answer === "dispute") {
    const owner = await ownerOf(row.propertyId ?? "");
    if (owner) {
      const body = "The broker says the commission payment did not arrive as marked.";
      await notifyUser(owner, {
        type: "broker:commission",
        title: "Commission disputed",
        body,
        localize: (t) => ({ title: t("Commission disputed"), body: t(body) }),
        data: { eventId: `${input.accrualId}:broker-dispute` },
        link: "/dashboard/admin/commissions",
        channels: ["in-app", "email"],
      });
    }
  }
}

/**
 * BRK-1, daily: initial commission on a lease that ended within 3 months of
 * starting is taken back. Each accrual is handled once (`autoClawback`).
 */
export async function runCommissionClawbacks(now: Date = new Date()): Promise<{ taken: number }> {
  await connectToDatabase();
  const rows = (await CommissionAccrual.find({
    kind: "initial",
    status: { $in: ["pending", "eligible", "approved", "paid"] },
    autoClawback: { $ne: true },
    clawbackOverridden: { $ne: true },
    leaseId: { $gt: "" },
    createdAt: { $gte: new Date(now.getTime() - (CLAWBACK_IF_LEFT_WITHIN_DAYS + 60) * DAY_MS) },
  })
    .limit(500)
    .lean()) as AccrualRow[];
  if (rows.length === 0) return { taken: 0 };
  const leases = (await Lease.find({
    _id: { $in: [...new Set(rows.map((r) => r.leaseId))] },
    status: "ended",
  })
    .select("_id startDate endDate")
    .lean()) as Array<{ _id: unknown; startDate: Date; endDate?: Date | null }>;
  const leftEarly = new Set(
    leases
      .filter(
        (l) =>
          l.endDate &&
          new Date(l.endDate).getTime() - new Date(l.startDate).getTime() <
            CLAWBACK_IF_LEFT_WITHIN_DAYS * DAY_MS,
      )
      .map((l) => String(l._id)),
  );
  let taken = 0;
  for (const row of rows) {
    if (!leftEarly.has(String(row.leaseId))) continue;
    const reason = "The tenant left within 3 months";
    const claimed = await CommissionAccrual.updateOne(
      { _id: row._id, autoClawback: { $ne: true }, status: row.status },
      row.status === "paid"
        ? { $set: { autoClawback: true } }
        : {
            $set: {
              autoClawback: true,
              status: "reversed",
              reversedAt: now,
              reversalReason: reason,
            },
          },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) continue;
    if (row.status === "paid") {
      // Paid outside already: the broker owes it back.
      await CommissionAccrual.create({
        attributionId: row.attributionId || "",
        agreementId: row.agreementId || "",
        brokerUserId: row.brokerUserId,
        propertyId: row.propertyId || "",
        unitId: row.unitId || "",
        leaseId: row.leaseId || "",
        invoiceId: row.invoiceId,
        kind: "clawback",
        snapshot: row.snapshot,
        basisMinor: 0,
        grossMinor: -Math.abs(row.netMinor ?? 0),
        taxMinor: 0,
        netMinor: -Math.abs(row.netMinor ?? 0),
        currency: row.currency || "KES",
        status: "eligible",
        eligibilityAt: now,
        autoClawback: true,
        metadata: { clawsBackAccrualId: String(row._id), reason, automatic: true },
      });
    }
    taken += 1;
    const params = { amount: money(row) };
    const body =
      row.status === "paid"
        ? "The tenant left within 3 months, so the {amount} commission is to be returned to the owner."
        : "The tenant left within 3 months, so the {amount} commission is cancelled.";
    const people = [row.brokerUserId, await ownerOf(row.propertyId ?? "")].filter(Boolean);
    for (const userId of people) {
      await notifyUser(userId, {
        type: "broker:commission",
        title: "Commission taken back",
        body: body.replace("{amount}", params.amount),
        localize: (t) => ({ title: t("Commission taken back"), body: t(body, params) }),
        data: { eventId: `${String(row._id)}:auto-clawback` },
        link:
          userId === row.brokerUserId
            ? "/dashboard/broker/commissions"
            : "/dashboard/admin/commissions",
        channels: ["in-app", "email"],
      });
    }
  }
  return { taken };
}

/** BRK-1 override: the system administrator undoes an automatic claw-back. */
export async function restoreCommission(input: { accrualId: string; actor: LedgerActor }) {
  if (input.actor.role !== "system-admin") {
    throw new CommissionSettlementError(
      "Only the system administrator can restore commission",
      403,
    );
  }
  const row = await load(input.accrualId);
  if (!row.autoClawback || row.kind !== "initial") {
    throw new CommissionSettlementError("Only an automatic claw-back can be undone", 409);
  }
  if (row.status === "reversed") {
    await CommissionAccrual.updateOne(
      { _id: row._id, status: "reversed" },
      {
        $set: {
          status: "eligible",
          reversedAt: null,
          reversalReason: "",
          autoClawback: false,
          clawbackOverridden: true,
        },
      },
    );
  } else {
    // It was paid: drop the "owed back" record that is still open.
    await CommissionAccrual.updateOne(
      { "metadata.clawsBackAccrualId": String(row._id), kind: "clawback", status: { $ne: "paid" } },
      {
        $set: {
          status: "reversed",
          reversedAt: new Date(),
          reversalReason: "Restored by the system administrator",
        },
      },
    );
    await CommissionAccrual.updateOne(
      { _id: row._id },
      { $set: { autoClawback: false, clawbackOverridden: true } },
    );
  }
}
