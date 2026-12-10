import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { type CrmActor, CrmError, requireDeveloper, seesMoney } from "@/lib/crm/actor";
import { requestApproval } from "@/lib/crm/approvals";
import {
  commissionBalance,
  commissionPool,
  earnedRows,
  type Split,
  stepsReached,
} from "@/lib/crm/commission-rules";
import { settingsOf } from "@/lib/crm/stock";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { SalesCommission } from "@/models/crm/Money";
import { SalesApproval } from "@/models/crm/Office";
import { Development, DevelopmentBroker, Reservation } from "@/models/Development";
import { User } from "@/models/User";

/**
 * Commission ledger for development sales (CRM phase 4). Earned rows are added
 * as a booking reaches each step; payouts and clawbacks need the developer's
 * approval; advances are recorded by the developer. Nothing is paid through
 * the platform.
 */

const MONEY = (value: number) => Math.round(value * 100) / 100;
export const COMMISSIONS_PATH = "/dashboard/admin/crm/commission";

interface BookingForCommission {
  _id: unknown;
  developerId: string;
  developmentId: string;
  status: string;
  price: number;
  brokerUserId?: string;
  splits?: Split[];
  instalments: { paidAmount: number }[];
}

/** Adds the earned rows for every step the booking has reached (each once). */
export async function earnCommissions(reservationId: string): Promise<{ added: number }> {
  await connectToDatabase();
  const booking = (await Reservation.findById(reservationId)
    .select("developerId developmentId status price brokerUserId splits instalments")
    .lean()) as BookingForCommission | null;
  if (!booking) return { added: 0 };
  const project = (await Development.findById(booking.developmentId)
    .select("name sales")
    .lean()) as { name: string; sales?: Record<string, never> } | null;
  if (!project) return { added: 0 };
  const settings = settingsOf(project);
  let brokerRate: number | null = null;
  if (booking.brokerUserId) {
    const deal = (await DevelopmentBroker.findOne({
      developmentId: booking.developmentId,
      brokerUserId: booking.brokerUserId,
    })
      .sort({ createdAt: -1 })
      .lean()) as { commissionPercent: number } | null;
    brokerRate = deal?.commissionPercent ?? null;
  }
  const pool = commissionPool({
    price: booking.price,
    brokerRatePercent: brokerRate,
    staffRatePercent: settings.staffCommissionPercent,
  });
  const paid = booking.instalments.reduce((sum, i) => sum + i.paidAmount, 0);
  const reached = stepsReached(settings.commissionSteps, {
    status: booking.status,
    price: booking.price,
    paid,
  });
  const rows = earnedRows(pool, booking.splits ?? [], settings.commissionSteps, reached);
  let added = 0;
  for (const row of rows) {
    try {
      await SalesCommission.create({
        developerId: booking.developerId,
        developmentId: booking.developmentId,
        reservationId,
        userId: row.userId,
        party: row.party,
        type: "earned",
        amount: row.amount,
        step: row.step,
        byUserId: "system",
      });
      added += 1;
      const amount = row.amount.toLocaleString("en-KE");
      await notifyUser(row.userId, {
        type: "crm:commission",
        title: "Commission earned",
        body: `KES ${amount} on a sale in ${project.name}.`,
        localize: (t) => ({
          title: t("Commission earned"),
          body: t("KES {amount} on a sale in {project}.", { amount, project: project.name }),
        }),
        data: { eventId: `${reservationId}:${row.userId}:step${row.step}`, reservationId },
        link:
          row.party === "broker"
            ? "/dashboard/broker/crm/commission"
            : "/dashboard/caretaker/crm/commission",
        channels: ["in-app"],
      });
    } catch (error) {
      // Already earned (unique per booking, person and step).
      if (!(error && typeof error === "object" && (error as { code?: number }).code === 11000)) {
        throw error;
      }
    }
  }
  return { added };
}

/**
 * After a cancellation with commission already earned, the developer decides
 * (client decision): an approval waits; approving reclaims it, rejecting keeps it.
 */
export async function flagClawback(reservationId: string): Promise<void> {
  await connectToDatabase();
  const booking = (await Reservation.findById(reservationId)
    .select("developerId developmentId clientId")
    .lean()) as { developerId: string; developmentId: string; clientId?: string } | null;
  if (!booking) return;
  const rows = (await SalesCommission.find({ reservationId })
    .select("userId party type amount")
    .lean()) as { userId: string; party: string; type: "earned" | "clawback"; amount: number }[];
  const byUser = new Map<string, { party: string; amount: number }>();
  for (const row of rows) {
    const current = byUser.get(row.userId) ?? { party: row.party, amount: 0 };
    current.amount +=
      row.type === "earned" ? row.amount : row.type === "clawback" ? -row.amount : 0;
    byUser.set(row.userId, current);
  }
  const people = [...byUser.entries()]
    .filter(([, v]) => v.amount > 0.009)
    .map(([userId, v]) => ({ userId, party: v.party, amount: MONEY(v.amount) }));
  if (people.length === 0) return;
  const exists = await SalesApproval.exists({ reservationId, kind: "clawback", status: "pending" });
  if (exists) return;
  await requestApproval(
    {
      kind: "developer",
      userId: booking.developerId,
      developerId: booking.developerId,
      permissions: [],
    },
    {
      kind: "clawback",
      developmentId: booking.developmentId,
      reservationId,
      clientId: booking.clientId ?? "",
      payload: { people },
      reason: "Booking cancelled after commission was earned. Reclaim it, or keep it?",
    },
  );
}

/** Carries out an approved clawback: reclaims what each person earned on the booking. */
export async function applyClawback(
  developerId: string,
  input: {
    reservationId: string;
    people: { userId: string; party: string; amount: number }[];
    approvalId: string;
    byUserId: string;
  },
): Promise<void> {
  for (const person of input.people) {
    if (!(person.amount > 0)) continue;
    await SalesCommission.create({
      developerId,
      reservationId: input.reservationId,
      userId: person.userId,
      party: person.party === "broker" ? "broker" : "staff",
      type: "clawback",
      amount: MONEY(person.amount),
      approvalId: input.approvalId,
      byUserId: input.byUserId,
      note: "Booking cancelled",
    });
  }
  await recordAudit({
    actor: { userId: input.byUserId, role: "admin" },
    action: "crm.commission_clawback",
    entityType: "reservation",
    entityId: input.reservationId,
    after: { people: input.people, approvalId: input.approvalId },
  });
}

// ------------------------------------------------------------------ payouts, advances

/** Finance (or the developer) asks to pay someone what they are owed. */
export async function requestPayout(
  actor: CrmActor,
  input: { userId: string; amount: number; note?: string },
): Promise<{ id: string }> {
  if (!seesMoney(actor)) throw new CrmError("You don't have access to this.", 403);
  const { owed } = await balanceOf(actor.developerId, input.userId);
  if (!(input.amount > 0) || input.amount > owed + 0.009) {
    throw new CrmError("The amount is more than what is owed", 400);
  }
  return requestApproval(actor, {
    kind: "commission_payout",
    payload: { userId: input.userId, amount: MONEY(input.amount), note: input.note ?? "" },
    reason: input.note ?? "",
  });
}

export async function applyPayout(
  developerId: string,
  input: { userId: string; amount: number; note?: string; approvalId: string; byUserId: string },
): Promise<void> {
  const { owed } = await balanceOf(developerId, input.userId);
  if (input.amount > owed + 0.009) throw new CrmError("The amount is more than what is owed", 409);
  const party = (await SalesCommission.findOne({ developerId, userId: input.userId })
    .select("party")
    .lean()) as { party?: string } | null;
  await SalesCommission.create({
    developerId,
    userId: input.userId,
    party: party?.party === "broker" ? "broker" : "staff",
    type: "payout",
    amount: MONEY(input.amount),
    note: input.note ?? "",
    approvalId: input.approvalId,
    byUserId: input.byUserId,
  });
  await recordAudit({
    actor: { userId: input.byUserId, role: "admin" },
    action: "crm.commission_payout",
    entityType: "user",
    entityId: input.userId,
    after: { amount: input.amount, approvalId: input.approvalId },
  });
  const amount = MONEY(input.amount).toLocaleString("en-KE");
  await notifyUser(input.userId, {
    type: "crm:commission",
    title: "Commission paid",
    body: `KES ${amount} was recorded as paid to you.`,
    localize: (t) => ({
      title: t("Commission paid"),
      body: t("KES {amount} was recorded as paid to you.", { amount }),
    }),
    data: { eventId: `${input.approvalId}:paid` },
    link:
      party?.party === "broker"
        ? "/dashboard/broker/crm/commission"
        : "/dashboard/caretaker/crm/commission",
    channels: ["in-app", "email"],
  });
}

/** The developer records an advance paid ahead of commission (deducted from what is earned). */
export async function recordAdvance(
  actor: CrmActor,
  input: { userId: string; party: "staff" | "broker"; amount: number; note?: string },
): Promise<void> {
  requireDeveloper(actor);
  if (!(input.amount > 0)) throw new CrmError("Enter the amount", 400);
  await SalesCommission.create({
    developerId: actor.developerId,
    userId: input.userId,
    party: input.party,
    type: "advance",
    amount: MONEY(input.amount),
    note: input.note ?? "",
    byUserId: actor.userId,
  });
  await recordAudit({
    actor: { userId: actor.userId, role: "admin" },
    action: "crm.commission_advance",
    entityType: "user",
    entityId: input.userId,
    after: { amount: input.amount, note: input.note ?? "" },
  });
}

// ------------------------------------------------------------------ reading

export async function balanceOf(developerId: string, userId: string) {
  await connectToDatabase();
  const rows = (await SalesCommission.find({ developerId, userId })
    .select("type amount")
    .lean()) as { type: "earned" | "advance" | "payout" | "clawback"; amount: number }[];
  return commissionBalance(rows);
}

export interface CommissionPerson {
  userId: string;
  name: string;
  party: "staff" | "broker";
  earned: number;
  advances: number;
  paid: number;
  clawedBack: number;
  owed: number;
}

export interface CommissionEntry {
  id: string;
  userId: string;
  name: string;
  type: "earned" | "advance" | "payout" | "clawback";
  amount: number;
  reservationId: string;
  projectName: string;
  step: number;
  note: string;
  at: string;
}

/** The developer and finance see everyone; staff and brokers see their own. */
export async function listCommission(
  actor: CrmActor,
): Promise<{ people: CommissionPerson[]; entries: CommissionEntry[] }> {
  await connectToDatabase();
  const query: Record<string, unknown> = { developerId: actor.developerId };
  if (!seesMoney(actor)) query.userId = actor.userId;
  const rows = (await SalesCommission.find(query).sort({ createdAt: -1 }).limit(2000).lean()) as {
    _id: unknown;
    userId: string;
    party: "staff" | "broker";
    type: "earned" | "advance" | "payout" | "clawback";
    amount: number;
    reservationId?: string;
    developmentId?: string;
    step?: number;
    note?: string;
    createdAt?: Date;
  }[];
  const ids = [...new Set(rows.map((r) => r.userId))].filter((id) => Types.ObjectId.isValid(id));
  const users = (await User.find({ _id: { $in: ids } })
    .select("name")
    .lean()) as { _id: unknown; name?: string }[];
  const names = new Map(users.map((u) => [String(u._id), u.name ?? ""]));
  const projectIds = [...new Set(rows.map((r) => r.developmentId).filter(Boolean))] as string[];
  const projects = (await Development.find({ _id: { $in: projectIds } })
    .select("name")
    .lean()) as { _id: unknown; name: string }[];
  const projectName = new Map(projects.map((p) => [String(p._id), p.name]));

  const people = new Map<string, CommissionPerson>();
  for (const row of rows) {
    const person =
      people.get(row.userId) ??
      ({
        userId: row.userId,
        name: names.get(row.userId) ?? "",
        party: row.party,
        earned: 0,
        advances: 0,
        paid: 0,
        clawedBack: 0,
        owed: 0,
      } as CommissionPerson);
    if (row.type === "earned") person.earned = MONEY(person.earned + row.amount);
    if (row.type === "advance") person.advances = MONEY(person.advances + row.amount);
    if (row.type === "payout") person.paid = MONEY(person.paid + row.amount);
    if (row.type === "clawback") person.clawedBack = MONEY(person.clawedBack + row.amount);
    person.owed = MONEY(person.earned - person.advances - person.paid - person.clawedBack);
    people.set(row.userId, person);
  }
  return {
    people: [...people.values()].sort((a, b) => b.owed - a.owed),
    entries: rows.slice(0, 500).map((r) => ({
      id: String(r._id),
      userId: r.userId,
      name: names.get(r.userId) ?? "",
      type: r.type,
      amount: r.amount,
      reservationId: r.reservationId ?? "",
      projectName: projectName.get(r.developmentId ?? "") ?? "",
      step: r.step ?? -1,
      note: r.note ?? "",
      at: new Date(r.createdAt ?? Date.now()).toISOString(),
    })),
  };
}

/** A broker's commission across every developer they sell for. */
export async function brokerCommission(brokerUserId: string) {
  await connectToDatabase();
  const rows = (await SalesCommission.find({ userId: brokerUserId, party: "broker" })
    .sort({ createdAt: -1 })
    .limit(1000)
    .lean()) as {
    _id: unknown;
    developerId: string;
    developmentId?: string;
    type: "earned" | "advance" | "payout" | "clawback";
    amount: number;
    note?: string;
    createdAt?: Date;
  }[];
  const projectIds = [...new Set(rows.map((r) => r.developmentId).filter(Boolean))] as string[];
  const projects = (await Development.find({ _id: { $in: projectIds } })
    .select("name")
    .lean()) as { _id: unknown; name: string }[];
  const projectName = new Map(projects.map((p) => [String(p._id), p.name]));
  return {
    balance: commissionBalance(rows),
    entries: rows.map((r) => ({
      id: String(r._id),
      type: r.type,
      amount: r.amount,
      projectName: projectName.get(r.developmentId ?? "") ?? "",
      note: r.note ?? "",
      at: new Date(r.createdAt ?? Date.now()).toISOString(),
    })),
  };
}
