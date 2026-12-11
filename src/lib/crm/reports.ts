import { Types } from "mongoose";
import { type CrmActor, CrmError, can, seesMoney } from "@/lib/crm/actor";
import { LEAD_STAGE_LABELS } from "@/lib/crm/lead-rules";
import { cashflow, type Instalment, monthsFrom } from "@/lib/crm/money-rules";
import { connectToDatabase } from "@/lib/mongoose";
import { SalesCommission, SalesReceipt } from "@/models/crm/Money";
import { SalesMeeting } from "@/models/crm/Office";
import { type LeadStage, SalesLead } from "@/models/crm/Sales";
import { DevelopmentUnit, Reservation } from "@/models/Development";
import { User } from "@/models/User";
import { countStates, effectiveState, type GridTotals, type SaleState } from "./stock-rules";

/**
 * Sales reports (CRM phase 6): the lead funnel, stock, collections, staff and
 * broker performance and lead sources, for a period and optionally a project.
 * Money figures only for the developer and finance.
 */

const MONEY = (value: number) => Math.round(value * 100) / 100;

export interface SalesForecast {
  /** The next 6 months' instalments still to be paid. */
  months: { month: string; expected: number }[];
  expectedTotal: number;
  openLeads: number;
  /** Share of finished leads that booked in the last 12 months; null with too few to tell. */
  bookingRate: number | null;
  likelyBookings: number | null;
  likelyValue: number | null;
}

/** Finished leads needed before a booking rate means anything. */
const ENOUGH_LEADS = 10;

export interface SalesReport {
  from: string;
  to: string;
  funnel: { stage: LeadStage; label: string; count: number }[];
  sources: { source: string; leads: number; booked: number }[];
  stock: GridTotals;
  bookings: { count: number; value: number; cancelled: number };
  sold: { count: number; value: number };
  collections: { received: number; receipts: number } | null;
  /** The developer and finance only: what is due in, and what open leads may bring. */
  forecast: SalesForecast | null;
  people: {
    userId: string;
    name: string;
    kind: "staff" | "broker";
    leads: number;
    siteVisits: number;
    bookings: number;
    sales: number;
    value: number;
    commission: number | null;
  }[];
}

export async function salesReport(
  actor: CrmActor,
  input: { from: Date; to: Date; developmentId?: string },
): Promise<SalesReport> {
  if (!can(actor, "reports_view")) throw new CrmError("You don't have access to this.", 403);
  await connectToDatabase();
  const base: Record<string, unknown> = { developerId: actor.developerId };
  if (input.developmentId) base.developmentId = input.developmentId;
  const inPeriod = { $gte: input.from, $lte: input.to };

  const [leads, units, bookings, receipts, visits, commissions] = await Promise.all([
    SalesLead.find({ ...base, createdAt: inPeriod })
      .select("stage source assignedToUserId brokerUserId")
      .lean() as Promise<
      { stage: LeadStage; source: string; assignedToUserId?: string; brokerUserId?: string }[]
    >,
    DevelopmentUnit.find(
      input.developmentId
        ? { developmentId: input.developmentId }
        : {
            developmentId: {
              $in: (
                (await (
                  await import("@/models/Development")
                ).Development.find({
                  developerId: actor.developerId,
                })
                  .select("_id")
                  .lean()) as { _id: unknown }[]
              ).map((d) => String(d._id)),
            },
          },
    )
      .select("saleStatus hold")
      .lean() as Promise<{ saleStatus: string; hold?: { until?: Date | null } }[]>,
    Reservation.find({ ...base, confirmedAt: inPeriod })
      .select("status price agentUserId brokerUserId soldAt clientId")
      .lean() as Promise<
      {
        status: string;
        price: number;
        agentUserId?: string;
        brokerUserId?: string;
        soldAt?: Date | null;
      }[]
    >,
    seesMoney(actor)
      ? (SalesReceipt.find({ ...base, kind: "receipt", voidedAt: null, paidOn: inPeriod })
          .select("amount")
          .lean() as Promise<{ amount: number }[]>)
      : Promise.resolve([] as { amount: number }[]),
    SalesMeeting.find({
      ...base,
      kind: "site_visit",
      status: "done",
      startsAt: inPeriod,
    })
      .select("hostUserId attendees")
      .lean() as Promise<{ hostUserId: string; attendees: { attendance: string }[] }[]>,
    seesMoney(actor)
      ? (SalesCommission.find({
          developerId: actor.developerId,
          type: "earned",
          createdAt: inPeriod,
        })
          .select("userId amount")
          .lean() as Promise<{ userId: string; amount: number }[]>)
      : Promise.resolve([] as { userId: string; amount: number }[]),
  ]);
  const sold = (await Reservation.find({ ...base, status: "sold", soldAt: inPeriod })
    .select("price agentUserId brokerUserId")
    .lean()) as { price: number; agentUserId?: string; brokerUserId?: string }[];

  const now = new Date();
  const funnel = (Object.keys(LEAD_STAGE_LABELS) as LeadStage[]).map((stage) => ({
    stage,
    label: LEAD_STAGE_LABELS[stage],
    count: leads.filter((l) => l.stage === stage).length,
  }));
  const sourceNames = [...new Set(leads.map((l) => l.source))];
  const sources = sourceNames
    .map((source) => ({
      source,
      leads: leads.filter((l) => l.source === source).length,
      booked: leads.filter((l) => l.source === source && ["booked", "won"].includes(l.stage))
        .length,
    }))
    .sort((a, b) => b.leads - a.leads);

  const ids = new Set<string>();
  for (const l of leads) {
    if (l.assignedToUserId) ids.add(l.assignedToUserId);
    if (l.brokerUserId) ids.add(l.brokerUserId);
  }
  for (const b of [...bookings, ...sold]) {
    if (b.agentUserId) ids.add(b.agentUserId);
    if (b.brokerUserId) ids.add(b.brokerUserId);
  }
  for (const v of visits) ids.add(v.hostUserId);
  const users = (await User.find({
    _id: { $in: [...ids].filter((id) => Types.ObjectId.isValid(id)) },
  })
    .select("name role")
    .lean()) as { _id: unknown; name?: string; role?: string }[];
  const people = users
    .map((u) => {
      const id = String(u._id);
      const broker = u.role === "broker";
      const mine = (b: { agentUserId?: string; brokerUserId?: string }) =>
        broker ? b.brokerUserId === id : b.agentUserId === id;
      const commission = commissions
        .filter((c) => c.userId === id)
        .reduce((s, c) => s + c.amount, 0);
      return {
        userId: id,
        name: u.name ?? "",
        kind: (broker ? "broker" : "staff") as "staff" | "broker",
        leads: leads.filter((l) => (broker ? l.brokerUserId : l.assignedToUserId) === id).length,
        siteVisits: visits.filter((v) => v.hostUserId === id).length,
        bookings: bookings.filter(mine).length,
        sales: sold.filter(mine).length,
        value: MONEY(sold.filter(mine).reduce((s, b) => s + b.price, 0)),
        commission: seesMoney(actor) ? MONEY(commission) : null,
      };
    })
    .filter((p) => p.userId !== actor.developerId)
    .sort((a, b) => b.value - a.value || b.bookings - a.bookings);

  return {
    from: input.from.toISOString(),
    to: input.to.toISOString(),
    funnel,
    sources,
    stock: countStates(units.map((u) => effectiveState(u, now) as SaleState)),
    bookings: {
      count: bookings.length,
      value: MONEY(bookings.reduce((s, b) => s + b.price, 0)),
      cancelled: bookings.filter((b) => b.status === "cancelled").length,
    },
    sold: { count: sold.length, value: MONEY(sold.reduce((s, b) => s + b.price, 0)) },
    collections: seesMoney(actor)
      ? { received: MONEY(receipts.reduce((s, r) => s + r.amount, 0)), receipts: receipts.length }
      : null,
    forecast: seesMoney(actor) ? await salesForecast(base, now) : null,
    people,
  };
}

async function salesForecast(base: Record<string, unknown>, now: Date): Promise<SalesForecast> {
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000);
  const [live, leads, recent] = await Promise.all([
    Reservation.find({ ...base, status: { $in: ["confirmed", "sold"] } })
      .select("instalments")
      .limit(5000)
      .lean() as Promise<{ instalments?: Instalment[] }[]>,
    SalesLead.aggregate<{ _id: string; count: number }>([
      {
        $match: {
          ...base,
          $or: [{ stage: { $nin: ["booked", "won", "lost"] } }, { updatedAt: { $gte: yearAgo } }],
        },
      },
      { $group: { _id: "$stage", count: { $sum: 1 } } },
    ]),
    Reservation.find({
      ...base,
      status: { $in: ["confirmed", "sold"] },
      confirmedAt: { $gte: yearAgo },
    })
      .select("price")
      .limit(5000)
      .lean() as Promise<{ price: number }[]>,
  ]);
  return forecastFrom(
    live.flatMap((r) => r.instalments ?? []),
    new Map(leads.map((row) => [row._id, row.count])),
    recent.map((r) => r.price),
    now,
  );
}

/** The forecast's sums (no database), from instalments, leads by stage and recent prices. */
export function forecastFrom(
  instalments: Instalment[],
  byStage: Map<string, number>,
  prices: number[],
  now: Date,
): SalesForecast {
  const months = cashflow([], instalments, monthsFrom(now, 6)).map(({ month, expected }) => ({
    month,
    expected,
  }));
  const count = (...stages: string[]) =>
    stages.reduce((sum, stage) => sum + (byStage.get(stage) ?? 0), 0);
  const openLeads = count("new", "contacted", "site_visit", "negotiating", "held");
  const won = count("booked", "won");
  const finished = won + count("lost");
  const bookingRate = finished >= ENOUGH_LEADS ? won / finished : null;
  const likelyBookings = bookingRate === null ? null : Math.round(openLeads * bookingRate);
  const average = prices.length ? prices.reduce((s, p) => s + p, 0) / prices.length : null;
  return {
    months,
    expectedTotal: MONEY(months.reduce((s, m) => s + m.expected, 0)),
    openLeads,
    bookingRate,
    likelyBookings,
    likelyValue:
      likelyBookings === null || average === null ? null : MONEY(likelyBookings * average),
  };
}
