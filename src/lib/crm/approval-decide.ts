import { type CrmActor, CrmError } from "@/lib/crm/actor";
import { type ApprovalRow, decideApproval, markApplied } from "@/lib/crm/approvals";

/**
 * The developer decides a request; an approval is carried out at once, except
 * a discount, which the person who asked uses when booking (`takeApproved`).
 * Handlers check their own state again, so a stale request fails safely.
 */

type Handler = (actor: CrmActor, row: ApprovalRow) => Promise<void>;

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : NaN);
const str = (value: unknown) => (typeof value === "string" ? value : "");

const HANDLERS: Partial<Record<ApprovalRow["kind"], Handler>> = {
  async price_change(actor, row) {
    const { changePrices } = await import("@/lib/crm/stock");
    const prices = Array.isArray(row.payload.prices) ? row.payload.prices : [];
    await changePrices(actor.developerId, {
      developmentId: row.developmentId ?? "",
      prices: prices.map((p: { unitId?: unknown; price?: unknown }) => ({
        unitId: str(p.unitId),
        price: p.price === null ? null : num(p.price),
      })),
      byUserId: actor.userId,
      approvalId: String(row._id),
    });
  },
  async unit_swap(actor, row) {
    const { swapUnit } = await import("@/lib/crm/stock");
    await swapUnit(actor.developerId, {
      id: row.reservationId ?? "",
      toUnitId: str(row.payload.toUnitId),
      byUserId: actor.userId,
      approvalId: String(row._id),
    });
  },
  async cancellation(actor, row) {
    const { cancelBooking } = await import("@/lib/crm/stock");
    const refund = num(row.payload.refundDue);
    await cancelBooking(actor.developerId, {
      id: row.reservationId ?? "",
      reason: row.reason || "Cancelled",
      byUserId: actor.userId,
      refundDue: Number.isNaN(refund) ? undefined : refund,
      approvalId: String(row._id),
    });
  },
  async schedule_revision(actor, row) {
    const { reviseBookingSchedule } = await import("@/lib/crm/stock");
    const rows = Array.isArray(row.payload.rows) ? row.payload.rows : [];
    await reviseBookingSchedule(actor.developerId, {
      id: row.reservationId ?? "",
      rows: rows.map((r: { dueDate?: unknown; amount?: unknown; label?: unknown }) => ({
        dueDate: new Date(str(r.dueDate)),
        amount: num(r.amount),
        label: str(r.label),
      })),
      byUserId: actor.userId,
      approvalId: String(row._id),
      reason: row.reason,
    });
  },
  async bucket_release(actor, row) {
    const { releaseAllocation } = await import("@/lib/crm/stock");
    await releaseAllocation(actor.developerId, {
      developmentId: row.developmentId ?? "",
      unitId: row.unitId ?? "",
      byUserId: actor.userId,
      approvalId: String(row._id),
    });
  },
  async clawback(actor, row) {
    const { applyClawback } = await import("@/lib/crm/commission");
    const people = Array.isArray(row.payload.people) ? row.payload.people : [];
    await applyClawback(actor.developerId, {
      reservationId: row.reservationId ?? "",
      people: people.map((p: { userId?: unknown; party?: unknown; amount?: unknown }) => ({
        userId: str(p.userId),
        party: str(p.party),
        amount: num(p.amount),
      })),
      approvalId: String(row._id),
      byUserId: actor.userId,
    });
  },
  async commission_payout(actor, row) {
    const { applyPayout } = await import("@/lib/crm/commission");
    await applyPayout(actor.developerId, {
      userId: str(row.payload.userId),
      amount: num(row.payload.amount),
      note: str(row.payload.note),
      approvalId: String(row._id),
      byUserId: actor.userId,
    });
  },
  async credit_note(actor, row) {
    const { applyCreditNote } = await import("@/lib/crm/money");
    await applyCreditNote(actor.developerId, row, actor.userId);
  },
  async refund(actor, row) {
    const { applyRefund } = await import("@/lib/crm/money");
    await applyRefund(actor.developerId, row, actor.userId);
  },
  async handover_override(actor, row) {
    const { handKeysOver } = await import("@/lib/crm/aftercare");
    await handKeysOver(actor.developerId, {
      reservationId: row.reservationId ?? "",
      byUserId: actor.userId,
      overrideReason: row.reason || "Approved by the developer",
    });
  },
};

/** Decide, then carry out an approval. If carrying it out fails, the error is shown. */
export async function decideAndApply(
  actor: CrmActor,
  id: string,
  decision: { approve: boolean; note?: string },
): Promise<void> {
  const row = await decideApproval(actor, id, decision);
  if (!decision.approve) return;
  const handler = HANDLERS[row.kind];
  if (!handler) return; // discount: used at booking.
  try {
    await handler(actor, row);
    await markApplied(id);
  } catch (error) {
    // Put it back to pending so the developer can try again once fixed.
    const { SalesApproval } = await import("@/models/crm/Office");
    await SalesApproval.updateOne(
      { _id: id, status: "approved", appliedAt: null },
      { $set: { status: "pending", decidedByUserId: "", decidedAt: null } },
    );
    if (error instanceof CrmError) throw error;
    throw error;
  }
}
