import { Types } from "mongoose";
import { type CrmActor, can, seesMoney } from "@/lib/crm/actor";
import { listSnags } from "@/lib/crm/aftercare";
import { clientScope } from "@/lib/crm/clients";
import { checklist, requiredDocuments } from "@/lib/crm/documents";
import { statementOf } from "@/lib/crm/money";
import { agingOf, owedOn } from "@/lib/crm/money-rules";
import { loadBooking } from "@/lib/crm/stock";
import { connectToDatabase } from "@/lib/mongoose";
import { SalesCommission } from "@/models/crm/Money";
import { SalesApproval } from "@/models/crm/Office";
import { SalesClient } from "@/models/crm/Sales";
import { Development, Reservation } from "@/models/Development";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

/** Read side of bookings for the sales screens (CRM). */

const MONEY = (value: number) => Math.round(value * 100) / 100;

export interface BookingListItem {
  id: string;
  developmentId: string;
  projectName: string;
  unitId: string;
  unitName: string;
  clientId: string;
  clientName: string;
  status: string;
  source: string;
  price: number;
  paid: number | null;
  owed: number | null;
  overdue: number | null;
  agentName: string;
  brokerName: string;
  confirmedAt: string | null;
  agreementDueAt: string | null;
  agreementLate: boolean;
  agreementSignedAt: string | null;
  paidInFull: boolean;
  keysHandedAt: string | null;
  splitsMissing: boolean;
}

interface Row {
  _id: unknown;
  developmentId: string;
  unitId: string;
  clientId?: string;
  buyerUserId?: string;
  status: string;
  source?: string;
  price: number;
  agentUserId?: string;
  brokerUserId?: string;
  createdByUserId?: string;
  confirmedAt?: Date | null;
  agreementDueAt?: Date | null;
  agreementSignedAt?: Date | null;
  paidInFullAt?: Date | null;
  keysHandedAt?: Date | null;
  splits?: { userId: string; kind: string; share: number }[];
  instalments: {
    number: number;
    label?: string;
    dueDate: Date;
    amount: number;
    paidAmount: number;
  }[];
}

async function names(ids: string[]): Promise<Map<string, string>> {
  const clean = [...new Set(ids.filter((id) => Types.ObjectId.isValid(id)))];
  if (clean.length === 0) return new Map();
  const rows = (await User.find({ _id: { $in: clean } })
    .select("name")
    .lean()) as {
    _id: unknown;
    name?: string;
  }[];
  return new Map(rows.map((r) => [String(r._id), r.name ?? ""]));
}

/** Bookings the actor may see (developer, finance, "all clients"; else their own). */
export async function listBookings(
  actor: CrmActor,
  filter: { developmentId?: string; status?: string; late?: boolean; q?: string } = {},
): Promise<BookingListItem[]> {
  await connectToDatabase();
  const query: Record<string, unknown> = {
    developerId: actor.developerId,
    status: filter.status
      ? filter.status
      : { $in: ["confirmed", "sold", "cancelled", "requested"] },
  };
  if (filter.developmentId) query.developmentId = filter.developmentId;
  if (actor.kind === "broker") query.brokerUserId = actor.userId;
  else if (!can(actor, "clients_all") && !seesMoney(actor)) {
    query.$or = [{ agentUserId: actor.userId }, { createdByUserId: actor.userId }];
  }
  if (filter.late) {
    query.status = "confirmed";
    query.agreementSignedAt = null;
    query.agreementDueAt = { $lte: new Date() };
  }
  if (filter.q) {
    const text = new RegExp(filter.q.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const clients = (await SalesClient.find({
      ...clientScope(actor),
      $or: [{ name: text }, { phones: text }],
    })
      .select("_id")
      .limit(200)
      .lean()) as { _id: unknown }[];
    query.clientId = { $in: clients.map((c) => String(c._id)) };
  }
  const rows = (await Reservation.find(query).sort({ createdAt: -1 }).limit(500).lean()) as Row[];
  const now = new Date();
  const [projects, units, clients, people] = await Promise.all([
    Development.find({ _id: { $in: [...new Set(rows.map((r) => r.developmentId))] } })
      .select("name")
      .lean() as Promise<{ _id: unknown; name: string }[]>,
    Unit.find({ _id: { $in: rows.map((r) => r.unitId) } })
      .select("name blockName")
      .lean() as Promise<{ _id: unknown; name: string; blockName?: string }[]>,
    SalesClient.find({
      _id: { $in: rows.map((r) => r.clientId).filter((id) => id && Types.ObjectId.isValid(id)) },
    })
      .select("name")
      .lean() as Promise<{ _id: unknown; name: string }[]>,
    names(rows.flatMap((r) => [r.agentUserId ?? "", r.brokerUserId ?? "", r.buyerUserId ?? ""])),
  ]);
  const p = new Map(projects.map((x) => [String(x._id), x.name]));
  const u = new Map(
    units.map((x) => [String(x._id), [x.name, x.blockName].filter(Boolean).join(" · ")]),
  );
  const c = new Map(clients.map((x) => [String(x._id), x.name]));
  const money = seesMoney(actor) || can(actor, "payments_record") || actor.kind === "staff";
  return rows.map((r) => {
    const paid = MONEY(r.instalments.reduce((s, i) => s + i.paidAmount, 0));
    return {
      id: String(r._id),
      developmentId: r.developmentId,
      projectName: p.get(r.developmentId) ?? "",
      unitId: r.unitId,
      unitName: u.get(r.unitId) ?? "",
      clientId: r.clientId ?? "",
      clientName: c.get(r.clientId ?? "") || people.get(r.buyerUserId ?? "") || "",
      status: r.status,
      source: r.source ?? "marketplace",
      price: r.price,
      paid: money ? paid : null,
      owed: money ? owedOn(r.instalments) : null,
      overdue: money ? agingOf(r.instalments, now).total : null,
      agentName: people.get(r.agentUserId ?? "") ?? "",
      brokerName: people.get(r.brokerUserId ?? "") ?? "",
      confirmedAt: r.confirmedAt ? new Date(r.confirmedAt).toISOString() : null,
      agreementDueAt: r.agreementDueAt ? new Date(r.agreementDueAt).toISOString() : null,
      agreementLate:
        r.status === "confirmed" &&
        !r.agreementSignedAt &&
        Boolean(r.agreementDueAt) &&
        new Date(r.agreementDueAt as Date) < now,
      agreementSignedAt: r.agreementSignedAt ? new Date(r.agreementSignedAt).toISOString() : null,
      paidInFull: Boolean(r.paidInFullAt),
      keysHandedAt: r.keysHandedAt ? new Date(r.keysHandedAt).toISOString() : null,
      splitsMissing:
        ["confirmed", "sold"].includes(r.status) &&
        Boolean(r.agentUserId || r.brokerUserId) &&
        (r.splits ?? []).length === 0,
    };
  });
}

/** One booking with everything the sales screens show. */
export async function bookingDetail(actor: CrmActor, id: string) {
  const row = (await loadBooking(actor, id)) as unknown as Row & {
    listPrice?: number;
    discountPercent?: number;
    planType?: string;
    depositAmount?: number;
    documents?: Parameters<typeof checklist>[0];
    conveyancing?: { stage?: string; history?: { stage: string; at: Date; note?: string }[] };
    finance?: {
      lender?: string;
      lenderType?: string;
      amount?: number;
      stage?: string;
      steps?: { stage: string; at: Date; note?: string; fileKey?: string }[];
    };
    scheduleHistory?: { replacedAt: Date; reason?: string }[];
    demandNotes?: { number: string; at: Date; overdue: number; payBy: Date }[];
    cancellation?: {
      outcome?: string;
      paid?: number;
      kept?: number;
      refundDue?: number;
      refundedAt?: Date | null;
    };
    keysOverride?: { reason?: string; at?: Date | null };
    closeReason?: string;
    message?: string;
  };
  const list = (
    await listBookings(actor, { developmentId: row.developmentId, status: row.status })
  ).find((b) => b.id === id);
  const client =
    row.clientId && Types.ObjectId.isValid(row.clientId)
      ? ((await SalesClient.findById(row.clientId)
          .select("name kind phones email taxPin identity claimCode userId")
          .lean()) as {
          name: string;
          kind?: string;
          phones?: string[];
          email?: string;
          taxPin?: string;
          identity?: {
            status?: string;
            verifiedAt?: Date | null;
            documentType?: string;
            last4?: string;
          };
          claimCode?: string;
          userId?: string;
        } | null)
      : null;
  const money = seesMoney(actor) || can(actor, "payments_record");
  const splitNames = await names((row.splits ?? []).map((s) => s.userId));
  const [statement, snags, approvals, commission] = await Promise.all([
    money ? statementOf(actor.developerId, id) : Promise.resolve(null),
    listSnags(id),
    SalesApproval.find({ reservationId: id, developerId: actor.developerId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean() as Promise<
      { _id: unknown; kind: string; status: string; reason?: string; createdAt?: Date }[]
    >,
    seesMoney(actor)
      ? (SalesCommission.find({ reservationId: id }).sort({ createdAt: 1 }).lean() as Promise<
          {
            _id: unknown;
            userId: string;
            type: string;
            amount: number;
            step?: number;
            createdAt?: Date;
          }[]
        >)
      : Promise.resolve([]),
  ]);
  const commissionNames = await names(commission.map((c) => c.userId));
  return {
    ...(list ?? {}),
    id,
    status: row.status,
    message: row.message ?? "",
    closeReason: row.closeReason ?? "",
    listPrice: row.listPrice ?? row.price,
    discountPercent: row.discountPercent ?? 0,
    planType: row.planType ?? "instalments",
    depositAmount: row.depositAmount ?? 0,
    schedule: row.instalments.map((i) => ({
      number: i.number,
      label: i.label ?? "",
      dueDate: new Date(i.dueDate).toISOString(),
      amount: i.amount,
      paidAmount: money ? i.paidAmount : null,
    })),
    scheduleRevisions: (row.scheduleHistory ?? []).map((h) => ({
      replacedAt: new Date(h.replacedAt).toISOString(),
      reason: h.reason ?? "",
    })),
    statement,
    client: client
      ? {
          name: client.name,
          kind: client.kind ?? "person",
          phone: client.phones?.[0] ?? "",
          email: client.email ?? "",
          taxPin: client.taxPin ?? "",
          identity: client.identity?.status ?? "none",
          identityVerifiedAt: client.identity?.verifiedAt
            ? new Date(client.identity.verifiedAt).toISOString()
            : null,
          claimCode: client.claimCode ?? "",
          hasAccount: Boolean(client.userId),
        }
      : null,
    splits: (row.splits ?? []).map((s) => ({ ...s, name: splitNames.get(s.userId) ?? "" })),
    agentUserId: row.agentUserId ?? "",
    brokerUserId: row.brokerUserId ?? "",
    documents: checklist(
      row.documents ?? [],
      requiredDocuments({
        clientKind: client?.kind ?? "person",
        planType: row.planType ?? "instalments",
      }),
    ),
    conveyancing: {
      stage: row.conveyancing?.stage ?? "",
      history: (row.conveyancing?.history ?? []).map((h) => ({
        stage: h.stage,
        at: new Date(h.at).toISOString(),
        note: h.note ?? "",
      })),
    },
    finance: {
      lender: row.finance?.lender ?? "",
      lenderType: row.finance?.lenderType ?? "",
      amount: row.finance?.amount ?? 0,
      stage: row.finance?.stage ?? "",
      steps: (row.finance?.steps ?? []).map((s) => ({
        stage: s.stage,
        at: new Date(s.at).toISOString(),
        note: s.note ?? "",
        fileUrl: s.fileKey ?? "",
      })),
    },
    demandNotes: (row.demandNotes ?? []).map((n) => ({
      number: n.number,
      at: new Date(n.at).toISOString(),
      overdue: n.overdue,
      payBy: new Date(n.payBy).toISOString(),
    })),
    cancellation: row.cancellation?.outcome
      ? {
          outcome: row.cancellation.outcome,
          paid: row.cancellation.paid ?? 0,
          kept: row.cancellation.kept ?? 0,
          refundDue: row.cancellation.refundDue ?? 0,
          refundedAt: row.cancellation.refundedAt
            ? new Date(row.cancellation.refundedAt).toISOString()
            : null,
        }
      : null,
    keysOverride: row.keysOverride?.reason ?? "",
    snags,
    approvals: approvals.map((a) => ({
      id: String(a._id),
      kind: a.kind,
      status: a.status,
      reason: a.reason ?? "",
      at: new Date(a.createdAt ?? Date.now()).toISOString(),
    })),
    commission: commission.map((c) => ({
      id: String(c._id),
      name: commissionNames.get(c.userId) ?? "",
      type: c.type,
      amount: c.amount,
      step: c.step ?? -1,
      at: new Date(c.createdAt ?? Date.now()).toISOString(),
    })),
  };
}

export type BookingDetail = Awaited<ReturnType<typeof bookingDetail>>;
