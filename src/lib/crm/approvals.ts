import { recordAudit } from "@/lib/audit-records";
import { type CrmActor, CrmError, requireDeveloper } from "@/lib/crm/actor";
import { APPROVAL_LABELS, type ApprovalKind } from "@/lib/crm/permissions";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { SalesApproval } from "@/models/crm/Office";
import { User } from "@/models/User";

/**
 * Approvals only the developer gives (CRM, decision 2026-12-10): discounts
 * (any discount above 0%), price changes, unit swaps, cancellations, refunds,
 * credit notes, commission payouts, revised payment schedules, release from an
 * allocation, commission clawbacks and keys without snag sign-off.
 *
 * Staff request; the developer approves or rejects. Some approvals are used
 * later by the person who asked (a discount at booking: `takeApproved`); the
 * rest are carried out when approved (`lib/crm/approval-decide`).
 */

export const SALES_APPROVALS_PATH = "/dashboard/admin/sales/approvals";

export interface ApprovalRow {
  _id: unknown;
  developerId: string;
  developmentId?: string;
  kind: ApprovalKind;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  payload: Record<string, unknown>;
  reservationId?: string;
  unitId?: string;
  clientId?: string;
  reason?: string;
  requestedByUserId: string;
  decidedByUserId?: string;
  decidedAt?: Date | null;
  decisionNote?: string;
  appliedAt?: Date | null;
  createdAt?: Date;
}

export async function requestApproval(
  actor: CrmActor,
  input: {
    kind: ApprovalKind;
    developmentId?: string;
    reservationId?: string;
    unitId?: string;
    clientId?: string;
    payload?: Record<string, unknown>;
    reason?: string;
  },
): Promise<{ id: string }> {
  await connectToDatabase();
  // One open request of a kind per booking (or unit) at a time.
  const open = await SalesApproval.exists({
    developerId: actor.developerId,
    kind: input.kind,
    status: "pending",
    ...(input.reservationId ? { reservationId: input.reservationId } : {}),
    ...(input.unitId && !input.reservationId ? { unitId: input.unitId } : {}),
  });
  if (open && (input.reservationId || input.unitId)) {
    throw new CrmError("A request like this is already waiting for the developer.", 409);
  }
  const created = (await SalesApproval.create({
    developerId: actor.developerId,
    developmentId: input.developmentId ?? "",
    kind: input.kind,
    payload: input.payload ?? {},
    reservationId: input.reservationId ?? "",
    unitId: input.unitId ?? "",
    clientId: input.clientId ?? "",
    reason: input.reason ?? "",
    requestedByUserId: actor.userId,
  })) as { _id: unknown };
  const id = String(created._id);
  if (actor.userId !== actor.developerId) {
    const who = (await User.findById(actor.userId).select("name").lean()) as {
      name?: string;
    } | null;
    const name = who?.name?.trim() || "A team member";
    const label = APPROVAL_LABELS[input.kind];
    await notifyUser(actor.developerId, {
      type: "crm:approval",
      title: "Approval needed",
      body: `${name} asks for approval: ${label}.`,
      localize: (t) => ({
        title: t("Approval needed"),
        body: t("{name} asks for approval: {kind}.", { name, kind: t(label) }),
      }),
      data: { eventId: `${id}:requested`, approvalId: id },
      link: SALES_APPROVALS_PATH,
      channels: ["in-app", "email"],
    });
  }
  return { id };
}

/** The developer's approvals: pending first, then the latest decided. */
export async function listApprovals(
  actor: CrmActor,
  filter: { status?: "pending" | "decided"; kind?: ApprovalKind } = {},
): Promise<ApprovalRow[]> {
  await connectToDatabase();
  const query: Record<string, unknown> = { developerId: actor.developerId };
  if (filter.status === "pending") query.status = "pending";
  if (filter.status === "decided") query.status = { $in: ["approved", "rejected"] };
  if (filter.kind) query.kind = filter.kind;
  // Staff see only what they asked for; the developer sees everything.
  if (actor.kind !== "developer") query.requestedByUserId = actor.userId;
  return (await SalesApproval.find(query)
    .sort({ status: -1, createdAt: -1 })
    .limit(300)
    .lean()) as ApprovalRow[];
}

export async function countPendingApprovals(developerId: string): Promise<number> {
  await connectToDatabase();
  return SalesApproval.countDocuments({ developerId, status: "pending" });
}

/** The developer decides. Returns the row as it was before the decision. */
export async function decideApproval(
  actor: CrmActor,
  id: string,
  decision: { approve: boolean; note?: string },
): Promise<ApprovalRow> {
  requireDeveloper(actor);
  await connectToDatabase();
  const row = (await SalesApproval.findOne({
    _id: id,
    developerId: actor.developerId,
  }).lean()) as ApprovalRow | null;
  if (!row) throw new CrmError("Request not found", 404);
  const now = new Date();
  const result = await SalesApproval.updateOne(
    { _id: id, status: "pending" },
    {
      $set: {
        status: decision.approve ? "approved" : "rejected",
        decidedByUserId: actor.userId,
        decidedAt: now,
        decisionNote: decision.note ?? "",
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new CrmError("This request was already decided.", 409);
  }
  await recordAudit({
    actor: { userId: actor.userId, role: "admin" },
    action: `crm.approval_${decision.approve ? "approved" : "rejected"}`,
    entityType: "sales_approval",
    entityId: id,
    before: { status: "pending" },
    after: { kind: row.kind, payload: row.payload, note: decision.note ?? "" },
  });
  if (row.requestedByUserId !== actor.userId) {
    const label = APPROVAL_LABELS[row.kind];
    const approved = decision.approve;
    await notifyUser(row.requestedByUserId, {
      type: "crm:approval",
      title: approved ? "Request approved" : "Request not approved",
      body: `${label}${decision.note ? `: ${decision.note}` : ""}`,
      localize: (t) => ({
        title: t(approved ? "Request approved" : "Request not approved"),
        body: `${t(label)}${decision.note ? `: ${decision.note}` : ""}`,
      }),
      data: { eventId: `${id}:decided`, approvalId: id },
      link: SALES_APPROVALS_PATH,
      channels: ["in-app", "email"],
    });
  }
  return row;
}

/** The person who asked withdraws a pending request. */
export async function withdrawApproval(actor: CrmActor, id: string): Promise<void> {
  await connectToDatabase();
  const result = await SalesApproval.updateOne(
    { _id: id, developerId: actor.developerId, requestedByUserId: actor.userId, status: "pending" },
    { $set: { status: "withdrawn", decidedAt: new Date() } },
  );
  if ((result?.modifiedCount ?? 0) === 0) throw new CrmError("Request not found", 404);
}

/**
 * Uses an approved request once (for example a discount at booking): it must
 * be approved, not used yet, of this kind and for this unit or booking.
 */
export async function takeApproved(input: {
  developerId: string;
  id: string;
  kind: ApprovalKind;
  unitId?: string;
  reservationId?: string;
}): Promise<ApprovalRow> {
  await connectToDatabase();
  const match: Record<string, unknown> = {
    _id: input.id,
    developerId: input.developerId,
    kind: input.kind,
    status: "approved",
    appliedAt: null,
  };
  if (input.unitId) match.unitId = input.unitId;
  if (input.reservationId) match.reservationId = input.reservationId;
  const row = (await SalesApproval.findOneAndUpdate(
    match,
    { $set: { appliedAt: new Date() } },
    { new: false },
  ).lean()) as ApprovalRow | null;
  if (!row) throw new CrmError("This needs the developer's approval first.", 409);
  return row;
}

/** Marks an approved request as carried out. */
export async function markApplied(id: string): Promise<void> {
  await SalesApproval.updateOne({ _id: id, appliedAt: null }, { $set: { appliedAt: new Date() } });
}
