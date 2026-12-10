import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { unitKindLabel } from "@/lib/building";
import {
  type CrmActor,
  CrmError,
  can,
  requireCan,
  requireDeveloper,
  seesMoney,
} from "@/lib/crm/actor";
import { takeApproved } from "@/lib/crm/approvals";
import { type ClientInput, clientScope, findOrCreateClient } from "@/lib/crm/clients";
import {
  type AllocationBucket,
  buildPlan,
  countStates,
  discountedPrice,
  effectiveState,
  type GridTotals,
  PlanError,
  type PlanType,
  reviseSchedule,
  type SaleState,
  takeableFilter,
  typologyTable,
} from "@/lib/crm/stock-rules";
import { blockLabel, floorName } from "@/lib/floor-names";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { SalesClient } from "@/models/crm/Sales";
import { Development, DevelopmentBroker, DevelopmentUnit, Reservation } from "@/models/Development";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

/**
 * Units for sale and bookings (CRM phase 1, decision 2026-12-10).
 *
 * Every change of a unit's state is one conditional update on `DevelopmentUnit`
 * (unique per unit), so two people can never hold, book or sell the same home.
 * A hold runs out by time (`takeableFilter`): no job frees it.
 */

export const SALES_PATH = "/dashboard/admin/crm";
export const PURCHASES_PATH = "/dashboard/member/purchases";
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MONEY = (value: number) => Math.round(value * 100) / 100;

export interface SalesSettings {
  holdHours: number;
  agreementDays: number;
  cancellation: { deposit: "refund" | "forfeit" | "fee"; feePercent: number };
  leadCreditDays: number;
  leadAlertHours: number;
  commissionSteps: {
    trigger: "booking" | "paid_percent" | "sold";
    paidPercent: number;
    share: number;
  }[];
  staffCommissionPercent: number;
  latePenalty: { enabled: boolean; percent: number; graceDays: number };
  brokersMayHold: boolean;
  defectsMonths: number;
  urgentFixHours: number;
  normalFixDays: number;
}

export const DEFAULT_SALES_SETTINGS: SalesSettings = {
  holdHours: 48,
  agreementDays: 30,
  cancellation: { deposit: "refund", feePercent: 0 },
  leadCreditDays: 90,
  leadAlertHours: 24,
  commissionSteps: [
    { trigger: "booking", paidPercent: 0, share: 50 },
    { trigger: "paid_percent", paidPercent: 50, share: 50 },
  ],
  staffCommissionPercent: 0,
  latePenalty: { enabled: false, percent: 0, graceDays: 0 },
  brokersMayHold: true,
  defectsMonths: 6,
  urgentFixHours: 48,
  normalFixDays: 14,
};

export interface ProjectRow {
  _id: unknown;
  developerId: string;
  propertyId: string;
  name: string;
  status: string;
  zone?: string;
  country?: string;
  location?: string;
  deposit: { kind: "fixed" | "percent"; value: number };
  plan: { instalments: number; everyMonths: number };
  sales?: Partial<SalesSettings>;
  sitePin?: { latitude?: number | null; longitude?: number | null; directions?: string };
  completedAt?: Date | null;
  serviceCharge?: {
    monthlyAmount?: number;
    covers?: string;
    managedBy?: string;
    contactPhone?: string;
    contactEmail?: string;
    documents?: { name: string; fileKey: string }[];
  };
}

export function settingsOf(project: { sales?: Partial<SalesSettings> | null }): SalesSettings {
  const own = project.sales ?? {};
  return {
    ...DEFAULT_SALES_SETTINGS,
    ...own,
    cancellation: { ...DEFAULT_SALES_SETTINGS.cancellation, ...(own.cancellation ?? {}) },
    latePenalty: { ...DEFAULT_SALES_SETTINGS.latePenalty, ...(own.latePenalty ?? {}) },
    commissionSteps:
      own.commissionSteps && own.commissionSteps.length > 0
        ? own.commissionSteps
        : DEFAULT_SALES_SETTINGS.commissionSteps,
  };
}

/** A project the actor may work on: the developer's own; brokers only theirs. */
export async function loadProject(actor: CrmActor, id: string): Promise<ProjectRow> {
  await connectToDatabase();
  if (actor.kind === "broker" && !actor.developmentIds.includes(id)) {
    throw new CrmError("Project not found", 404);
  }
  const row = (await Development.findOne({
    _id: id,
    developerId: actor.developerId,
  }).lean()) as ProjectRow | null;
  if (!row) throw new CrmError("Project not found", 404);
  return row;
}

/** The developer's projects the actor works on, newest first. */
export async function listProjects(actor: CrmActor): Promise<ProjectRow[]> {
  await connectToDatabase();
  const query: Record<string, unknown> = { developerId: actor.developerId };
  if (actor.kind === "broker") query._id = { $in: actor.developmentIds };
  return (await Development.find(query)
    .select("developerId propertyId name status zone country location deposit plan sales")
    .sort({ createdAt: -1 })
    .lean()) as ProjectRow[];
}

async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const clean = [...new Set(ids.filter((id) => Types.ObjectId.isValid(id)))];
  if (clean.length === 0) return new Map();
  const rows = (await User.find({ _id: { $in: clean } })
    .select("name")
    .lean()) as { _id: unknown; name?: string }[];
  return new Map(rows.map((r) => [String(r._id), r.name?.trim() || ""]));
}

// ------------------------------------------------------------------ the grid

export interface GridUnit {
  unitId: string;
  name: string;
  block: string;
  floor: string;
  floorLevel: number;
  kind: string;
  beds: number;
  baths: number;
  area: number;
  /** null: no price yet (not for sale). */
  price: number | null;
  listPrice: number;
  state: SaleState | null;
  hold: {
    byUserId: string;
    byName: string;
    clientId: string;
    /** Only shown to those who may see the client. */
    clientName: string;
    until: string;
    mine: boolean;
  } | null;
  offSaleReason: string;
  allocation: { bucket: AllocationBucket; party: string } | null;
  reservationId: string;
  buyerName: string;
}

interface DevUnitRow {
  unitId: string;
  price: number;
  listPrice?: number;
  saleStatus: string;
  hold?: { clientId?: string; byUserId?: string; until?: Date | null } | null;
  offSaleReason?: string;
  allocation?: { bucket?: string; party?: string } | null;
  reservationId?: string;
}

interface UnitInfo {
  _id: unknown;
  name: string;
  blockName: string;
  floorLevel: number;
  floorLabel?: string;
  layout?: string | null;
  hasDsq?: boolean;
  houseStyle?: string | null;
  storeys?: number | null;
  spanFloors?: number | null;
  beds?: number;
  baths?: number;
  area?: number;
  purpose?: string | null;
  dsqOf?: string;
}

export interface StockView {
  project: {
    id: string;
    name: string;
    status: string;
    zone: string;
    settings: SalesSettings;
    sitePin: { latitude: number | null; longitude: number | null; directions: string };
    serviceCharge: {
      monthlyAmount: number;
      covers: string;
      managedBy: string;
      contactPhone: string;
      contactEmail: string;
      documents: { name: string; fileKey: string }[];
    };
  };
  units: GridUnit[];
  totals: GridTotals;
  typology: ReturnType<typeof typologyTable>;
}

/** Every unit of the project with where it stands, the totals and the typology table. */
export async function getStock(actor: CrmActor, developmentId: string): Promise<StockView> {
  const project = await loadProject(actor, developmentId);
  const now = new Date();
  const [units, forSale] = await Promise.all([
    Unit.find({ propertyId: project.propertyId, deletedAt: null })
      .select(
        "name blockName floorLevel floorLabel layout hasDsq houseStyle storeys spanFloors beds baths area purpose dsqOf",
      )
      .sort({ blockName: 1, floorLevel: 1, name: 1 })
      .lean() as Promise<UnitInfo[]>,
    DevelopmentUnit.find({ developmentId }).lean() as Promise<DevUnitRow[]>,
  ]);
  const byUnit = new Map(forSale.map((u) => [u.unitId, u]));

  const reservationIds = forSale.map((u) => u.reservationId).filter(Boolean) as string[];
  const bookings = reservationIds.length
    ? ((await Reservation.find({ _id: { $in: reservationIds } })
        .select("clientId buyerUserId")
        .lean()) as { _id: unknown; clientId?: string; buyerUserId?: string }[])
    : [];
  const holdClientIds = forSale
    .filter((u) => effectiveState(u, now) === "held")
    .map((u) => u.hold?.clientId ?? "");
  const clientIds = [...bookings.map((b) => b.clientId ?? ""), ...holdClientIds].filter((id) =>
    Types.ObjectId.isValid(id),
  );
  // Client names only for the clients this actor may see.
  const visibleClients = clientIds.length
    ? ((await SalesClient.find({ ...clientScope(actor), _id: { $in: clientIds } })
        .select("name")
        .lean()) as { _id: unknown; name: string }[])
    : [];
  const clientNames = new Map(visibleClients.map((c) => [String(c._id), c.name]));
  const bookingClient = new Map(bookings.map((b) => [String(b._id), b.clientId ?? ""]));
  const holders = await namesOf(forSale.map((u) => u.hold?.byUserId ?? ""));

  const grid: GridUnit[] = units
    .filter((u) => u.purpose !== "parking")
    .map((u) => {
      const id = String(u._id);
      const sale = byUnit.get(id);
      const state = sale ? effectiveState(sale, now) : null;
      const held = state === "held" && sale?.hold;
      const bucket = sale?.allocation?.bucket as AllocationBucket | "" | undefined;
      return {
        unitId: id,
        name: u.name,
        block: blockLabel(u.blockName),
        floor: floorName(u.floorLevel, u.floorLabel),
        floorLevel: u.floorLevel,
        kind: unitKindLabel(u as Parameters<typeof unitKindLabel>[0]),
        beds: u.beds ?? 0,
        baths: u.baths ?? 0,
        area: u.area ?? 0,
        price: sale ? sale.price : null,
        listPrice: sale ? sale.listPrice || sale.price : 0,
        state,
        hold: held
          ? {
              byUserId: sale.hold?.byUserId ?? "",
              byName: holders.get(sale.hold?.byUserId ?? "") ?? "",
              clientId: clientNames.has(sale.hold?.clientId ?? "")
                ? (sale.hold?.clientId ?? "")
                : "",
              clientName: clientNames.get(sale.hold?.clientId ?? "") ?? "",
              until: new Date(sale.hold?.until ?? now).toISOString(),
              mine: sale.hold?.byUserId === actor.userId,
            }
          : null,
        offSaleReason:
          state === "blocked" || state === "withheld" ? (sale?.offSaleReason ?? "") : "",
        allocation:
          state === "allocated" && bucket ? { bucket, party: sale?.allocation?.party ?? "" } : null,
        reservationId: actor.kind === "broker" ? "" : (sale?.reservationId ?? ""),
        buyerName: clientNames.get(bookingClient.get(sale?.reservationId ?? "") ?? "") ?? "",
      };
    });

  const priced = grid.filter((u) => u.state !== null);
  return {
    project: {
      id: developmentId,
      name: project.name,
      status: project.status,
      zone: project.zone ?? "",
      settings: settingsOf(project),
      sitePin: {
        latitude: project.sitePin?.latitude ?? null,
        longitude: project.sitePin?.longitude ?? null,
        directions: project.sitePin?.directions ?? "",
      },
      serviceCharge: {
        monthlyAmount: project.serviceCharge?.monthlyAmount ?? 0,
        covers: project.serviceCharge?.covers ?? "",
        managedBy: project.serviceCharge?.managedBy ?? "",
        contactPhone: project.serviceCharge?.contactPhone ?? "",
        contactEmail: project.serviceCharge?.contactEmail ?? "",
        documents: (project.serviceCharge?.documents ?? []).map((d) => ({
          name: d.name,
          fileKey: d.fileKey,
        })),
      },
    },
    units: grid,
    totals: countStates(priced.map((u) => u.state as SaleState)),
    typology: typologyTable(
      priced.map((u) => ({
        type: u.kind,
        beds: u.beds,
        state: u.state as SaleState,
        price: u.price ?? 0,
      })),
    ),
  };
}

async function loadSaleUnit(developmentId: string, unitId: string): Promise<DevUnitRow> {
  const row = (await DevelopmentUnit.findOne({
    developmentId,
    unitId,
  }).lean()) as DevUnitRow | null;
  if (!row) throw new CrmError("This unit has no price yet.", 404);
  return row;
}

async function visibleClient(actor: CrmActor, clientId: string) {
  if (!Types.ObjectId.isValid(clientId)) throw new CrmError("Client not found", 404);
  const client = (await SalesClient.findOne({ ...clientScope(actor), _id: clientId }).lean()) as {
    _id: unknown;
    name: string;
    userId?: string;
    brokerUserId?: string;
  } | null;
  if (!client) throw new CrmError("Client not found", 404);
  return client;
}

// ------------------------------------------------------------------ holds

/** Holds a unit for a client for the project's hold hours (48 by default). */
export async function placeHold(
  actor: CrmActor,
  input: { developmentId: string; unitId: string; clientId: string },
): Promise<{ until: Date }> {
  requireCan(actor, "units_hold");
  const project = await loadProject(actor, input.developmentId);
  const settings = settingsOf(project);
  if (actor.kind === "broker" && !settings.brokersMayHold) {
    throw new CrmError("Brokers can't hold units on this project.", 403);
  }
  if (project.status === "handed_over") throw new CrmError("This project was handed over.", 409);
  await visibleClient(actor, input.clientId);
  await loadSaleUnit(input.developmentId, input.unitId);
  const now = new Date();
  const until = new Date(now.getTime() + settings.holdHours * HOUR_MS);
  const result = await DevelopmentUnit.updateOne(
    { developmentId: input.developmentId, unitId: input.unitId, ...takeableFilter(now) },
    {
      $set: {
        saleStatus: "held",
        hold: { clientId: input.clientId, byUserId: actor.userId, at: now, until },
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new CrmError("This unit is no longer available.", 409);
  }
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.unit_held",
    entityType: "development_unit",
    entityId: input.unitId,
    after: { clientId: input.clientId, until },
  });
  return { until };
}

/** The person who placed a hold (or the developer) lets the unit go. */
export async function releaseHold(
  actor: CrmActor,
  input: { developmentId: string; unitId: string },
): Promise<void> {
  await loadProject(actor, input.developmentId);
  const match: Record<string, unknown> = {
    developmentId: input.developmentId,
    unitId: input.unitId,
    saleStatus: "held",
  };
  if (actor.kind !== "developer") match["hold.byUserId"] = actor.userId;
  const result = await DevelopmentUnit.updateOne(match, {
    $set: { saleStatus: "available", hold: { clientId: "", byUserId: "", at: null, until: null } },
  });
  if ((result?.modifiedCount ?? 0) === 0) throw new CrmError("This hold is not yours.", 403);
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.hold_released",
    entityType: "development_unit",
    entityId: input.unitId,
  });
}

// ------------------------------------------------------------------ off sale, allocation

const CLEAR_HOLD = { clientId: "", byUserId: "", at: null, until: null };

/** Developer: keep a unit off sale (blocked / withheld, with a reason) or put it back. */
export async function setOffSale(
  actor: CrmActor,
  input: {
    developmentId: string;
    unitId: string;
    state: "blocked" | "withheld" | "available";
    reason?: string;
  },
): Promise<void> {
  requireDeveloper(actor);
  await loadProject(actor, input.developmentId);
  await loadSaleUnit(input.developmentId, input.unitId);
  const now = new Date();
  const match =
    input.state === "available"
      ? { saleStatus: { $in: ["blocked", "withheld"] } }
      : takeableFilter(now);
  const result = await DevelopmentUnit.updateOne(
    { developmentId: input.developmentId, unitId: input.unitId, ...match },
    {
      $set: {
        saleStatus: input.state,
        offSaleReason: input.state === "available" ? "" : (input.reason ?? ""),
        hold: CLEAR_HOLD,
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new CrmError("This unit can't be changed now (it may be held or booked).", 409);
  }
  await recordAudit({
    actor: { userId: actor.userId, role: "admin" },
    action: `crm.unit_${input.state}`,
    entityType: "development_unit",
    entityId: input.unitId,
    after: { state: input.state, reason: input.reason ?? "" },
  });
}

/** Developer: ring-fence a unit for a landowner, partner or bulk buyer (can't be held or sold). */
export async function allocateUnit(
  actor: CrmActor,
  input: { developmentId: string; unitId: string; bucket: AllocationBucket; party: string },
): Promise<void> {
  requireDeveloper(actor);
  await loadProject(actor, input.developmentId);
  await loadSaleUnit(input.developmentId, input.unitId);
  const result = await DevelopmentUnit.updateOne(
    { developmentId: input.developmentId, unitId: input.unitId, ...takeableFilter(new Date()) },
    {
      $set: {
        saleStatus: "allocated",
        allocation: { bucket: input.bucket, party: input.party },
        hold: CLEAR_HOLD,
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new CrmError("This unit can't be allocated now (it may be held or booked).", 409);
  }
  await recordAudit({
    actor: { userId: actor.userId, role: "admin" },
    action: "crm.unit_allocated",
    entityType: "development_unit",
    entityId: input.unitId,
    after: { bucket: input.bucket, party: input.party },
  });
}

/** Release from an allocation back to sale: the developer does it, or approves a request. */
export async function releaseAllocation(
  developerId: string,
  input: { developmentId: string; unitId: string; byUserId: string; approvalId?: string },
): Promise<void> {
  await connectToDatabase();
  const project = await Development.exists({ _id: input.developmentId, developerId });
  if (!project) throw new CrmError("Project not found", 404);
  const before = (await DevelopmentUnit.findOne({
    developmentId: input.developmentId,
    unitId: input.unitId,
    saleStatus: "allocated",
  }).lean()) as DevUnitRow | null;
  if (!before) throw new CrmError("This unit is not allocated.", 409);
  const result = await DevelopmentUnit.updateOne(
    { developmentId: input.developmentId, unitId: input.unitId, saleStatus: "allocated" },
    { $set: { saleStatus: "available", allocation: { bucket: "", party: "" } } },
  );
  if ((result?.modifiedCount ?? 0) === 0) throw new CrmError("This unit is not allocated.", 409);
  await recordAudit({
    actor: { userId: input.byUserId, role: "admin" },
    action: "crm.allocation_released",
    entityType: "development_unit",
    entityId: input.unitId,
    before: { allocation: before.allocation },
    after: { approvalId: input.approvalId ?? "" },
  });
}

// ------------------------------------------------------------------ prices, settings

/**
 * New prices (developer, or a price change the developer approved). Booked and
 * sold units keep the price they were sold at; the list price is the new price.
 */
export async function changePrices(
  developerId: string,
  input: {
    developmentId: string;
    prices: { unitId: string; price: number | null }[];
    byUserId: string;
    approvalId?: string;
  },
): Promise<{ changed: number }> {
  await connectToDatabase();
  const project = (await Development.findOne({
    _id: input.developmentId,
    developerId,
  }).lean()) as ProjectRow | null;
  if (!project) throw new CrmError("Project not found", 404);
  const ids = input.prices.map((p) => p.unitId).filter((id) => Types.ObjectId.isValid(id));
  const units = (await Unit.find({
    _id: { $in: ids },
    propertyId: project.propertyId,
    deletedAt: null,
  })
    .select("_id")
    .lean()) as { _id: unknown }[];
  const valid = new Set(units.map((u) => String(u._id)));
  let changed = 0;
  const changes: { unitId: string; from: number | null; to: number | null }[] = [];
  for (const { unitId, price } of input.prices) {
    if (!valid.has(unitId)) throw new CrmError("A unit is not in this project", 400);
    const existing = (await DevelopmentUnit.findOne({ unitId }).lean()) as DevUnitRow | null;
    if (existing && ["reserved", "sold"].includes(existing.saleStatus)) continue;
    if (price === null) {
      const gone = await DevelopmentUnit.deleteOne({ unitId, saleStatus: "available" });
      if ((gone?.deletedCount ?? 0) > 0) {
        changed += 1;
        changes.push({ unitId, from: existing?.price ?? null, to: null });
      }
      continue;
    }
    if (!Number.isFinite(price) || price < 1) throw new CrmError("Enter a price", 400);
    await DevelopmentUnit.updateOne(
      { unitId },
      {
        $set: { price: MONEY(price), listPrice: MONEY(price) },
        $setOnInsert: {
          developmentId: input.developmentId,
          propertyId: project.propertyId,
          unitId,
          saleStatus: "available",
        },
      },
      { upsert: true },
    );
    if (existing?.price !== MONEY(price)) {
      changed += 1;
      changes.push({ unitId, from: existing?.price ?? null, to: MONEY(price) });
    }
  }
  if (changes.length > 0) {
    await recordAudit({
      actor: { userId: input.byUserId, role: "admin" },
      action: "crm.prices_changed",
      entityType: "development",
      entityId: input.developmentId,
      after: { changes: changes.slice(0, 200), approvalId: input.approvalId ?? "" },
    });
  }
  return { changed };
}

export interface ProjectSalesInput {
  zone?: string;
  sitePin?: { latitude: number | null; longitude: number | null; directions?: string };
  sales?: Partial<SalesSettings>;
  serviceCharge?: {
    monthlyAmount?: number;
    covers?: string;
    managedBy?: string;
    contactPhone?: string;
    contactEmail?: string;
    documents?: { name: string; fileKey: string }[];
  };
}

/** Developer: the project's zone, map pin, sales rules and service-charge information. */
export async function updateProjectSales(
  actor: CrmActor,
  developmentId: string,
  input: ProjectSalesInput,
): Promise<void> {
  requireDeveloper(actor);
  const project = await loadProject(actor, developmentId);
  const set: Record<string, unknown> = {};
  if (input.zone !== undefined) set.zone = input.zone;
  if (input.sitePin) set.sitePin = { directions: "", ...input.sitePin };
  if (input.sales) {
    const next = { ...settingsOf(project), ...input.sales };
    if (input.sales.commissionSteps) {
      const total = input.sales.commissionSteps.reduce((sum, s) => sum + s.share, 0);
      if (Math.abs(total - 100) > 0.001) {
        throw new CrmError("The commission steps must add up to 100%", 400);
      }
    }
    set.sales = next;
  }
  if (input.serviceCharge) {
    const current =
      (
        (await Development.findById(developmentId).select("serviceCharge").lean()) as {
          serviceCharge?: Record<string, unknown>;
        } | null
      )?.serviceCharge ?? {};
    set.serviceCharge = { ...current, ...input.serviceCharge };
  }
  if (Object.keys(set).length === 0) return;
  await Development.updateOne({ _id: developmentId }, { $set: set });
  await recordAudit({
    actor: { userId: actor.userId, role: "admin" },
    action: "crm.project_settings_changed",
    entityType: "development",
    entityId: developmentId,
    before: { sales: project.sales ?? null, zone: project.zone ?? "" },
    after: set,
  });
}

// ------------------------------------------------------------------ bookings

export interface BookingInput {
  developmentId: string;
  unitId: string;
  /** An existing client file, or the details of a new one (found by phone first). */
  clientId?: string;
  client?: ClientInput;
  planType: PlanType;
  instalments?: number;
  everyMonths?: number;
  stages?: { label: string; percent: number; dueDate?: Date | null }[];
  balanceDays?: number;
  /** An approved discount request for this unit. */
  discountApprovalId?: string;
  /** In-house sales staff credited (defaults to the staff member booking). */
  agentUserId?: string;
  /** The project broker who brought the buyer (one per unit). */
  brokerUserId?: string;
  note?: string;
}

async function checkAgent(developerId: string, userId: string): Promise<void> {
  const { listSalesTeam } = await import("@/lib/crm/team");
  const team = await listSalesTeam(developerId);
  if (!team.some((m) => m.id === userId && m.title === "sales")) {
    throw new CrmError("Choose a sales agent from your team.", 400);
  }
}

/** Shares when only one party is credited; staff + broker shares are set by the developer. */
export function defaultSplits(agentUserId: string, brokerUserId: string) {
  if (agentUserId && !brokerUserId) return [{ userId: agentUserId, kind: "staff", share: 100 }];
  if (brokerUserId && !agentUserId) return [{ userId: brokerUserId, kind: "broker", share: 100 }];
  return [];
}

/**
 * Books a unit for a client (deposit agreed): the unit becomes Booked, the
 * payment plan is made, and the booking-to-agreement timer starts.
 */
export async function bookUnit(actor: CrmActor, input: BookingInput): Promise<{ id: string }> {
  requireCan(actor, "bookings_make");
  const project = await loadProject(actor, input.developmentId);
  if (project.status === "handed_over") throw new CrmError("This project was handed over.", 409);
  const settings = settingsOf(project);

  let client: { _id: unknown; name: string; userId?: string; brokerUserId?: string };
  if (input.clientId) client = await visibleClient(actor, input.clientId);
  else if (input.client) {
    client = (await findOrCreateClient(actor, input.client, settings.leadCreditDays)).client;
  } else throw new CrmError("Choose the client", 400);
  const clientId = String(client._id);

  const sale = await loadSaleUnit(input.developmentId, input.unitId);
  const listPrice = sale.listPrice || sale.price;

  // Credit: the agent (staff booking for themselves by default) and the project broker.
  const agentUserId = input.agentUserId ?? (actor.kind === "staff" ? actor.userId : "");
  if (agentUserId) await checkAgent(actor.developerId, agentUserId);
  const brokerUserId = input.brokerUserId ?? client.brokerUserId ?? "";
  if (brokerUserId) {
    const onProject = await DevelopmentBroker.exists({
      developmentId: input.developmentId,
      brokerUserId,
      status: "active",
    });
    if (!onProject) throw new CrmError("That broker does not sell this project.", 400);
  }

  // Check the discount before taking the unit; it is used once the unit is ours.
  let discountPercent = 0;
  if (input.discountApprovalId) {
    if (!Types.ObjectId.isValid(input.discountApprovalId)) {
      throw new CrmError("This needs the developer's approval first.", 409);
    }
  }

  const now = new Date();
  const id = new Types.ObjectId();
  // Take the unit: free, a hold that ran out, or held for this same client.
  const taken = await DevelopmentUnit.updateOne(
    {
      developmentId: input.developmentId,
      unitId: input.unitId,
      $or: [...takeableFilter(now).$or, { saleStatus: "held", "hold.clientId": clientId }],
    },
    {
      $set: {
        saleStatus: "reserved",
        reservationId: String(id),
        buyerUserId: client.userId ?? "",
        hold: CLEAR_HOLD,
      },
    },
  );
  if ((taken?.modifiedCount ?? 0) === 0) {
    throw new CrmError("This unit is no longer available.", 409);
  }
  const giveBack = () =>
    DevelopmentUnit.updateOne(
      { unitId: input.unitId, reservationId: String(id) },
      { $set: { saleStatus: "available", reservationId: "", buyerUserId: "" } },
    );

  try {
    if (input.discountApprovalId) {
      const approval = await takeApproved({
        developerId: actor.developerId,
        id: input.discountApprovalId,
        kind: "discount",
        unitId: input.unitId,
      });
      discountPercent = Number(approval.payload?.discountPercent ?? 0);
      if (!(discountPercent > 0 && discountPercent < 100)) {
        throw new CrmError("The approved discount is not valid.", 409);
      }
    }
    const price = discountedPrice(listPrice, discountPercent);
    let instalments: ReturnType<typeof buildPlan>;
    try {
      instalments = buildPlan(
        {
          price,
          deposit: project.deposit,
          planType: input.planType,
          instalments: input.instalments ?? project.plan.instalments,
          everyMonths: input.everyMonths ?? project.plan.everyMonths,
          stages: input.stages,
          balanceDays: input.balanceDays,
        },
        now,
      );
    } catch (error) {
      if (error instanceof PlanError) throw new CrmError(error.message, 400);
      throw error;
    }
    await Reservation.create({
      _id: id,
      developmentId: input.developmentId,
      propertyId: project.propertyId,
      unitId: input.unitId,
      developerId: actor.developerId,
      buyerUserId: client.userId ?? "",
      status: "confirmed",
      price,
      listPrice,
      discountPercent,
      message: input.note ?? "",
      brokerUserId,
      agentUserId,
      splits: defaultSplits(agentUserId, brokerUserId),
      depositAmount: instalments[0]?.amount ?? 0,
      instalments,
      planType: input.planType,
      confirmedAt: now,
      clientId,
      source: "team",
      createdByUserId: actor.userId,
      agreementDueAt: new Date(now.getTime() + settings.agreementDays * DAY_MS),
    });
  } catch (error) {
    await giveBack();
    if (error && typeof error === "object" && (error as { code?: number }).code === 11000) {
      throw new CrmError("This unit is no longer available.", 409);
    }
    throw error;
  }

  // Other open marketplace requests for this home are declined.
  await Reservation.updateMany(
    { unitId: input.unitId, status: "requested" },
    { $set: { status: "declined", closedAt: now, closeReason: "Reserved by another buyer" } },
  );

  await afterBooking(String(id));
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.booking_created",
    entityType: "reservation",
    entityId: String(id),
    after: {
      unitId: input.unitId,
      clientId,
      listPrice,
      discountPercent,
      planType: input.planType,
      agentUserId,
      brokerUserId,
    },
  });
  if (actor.userId !== actor.developerId) {
    await notifyUser(actor.developerId, {
      type: "crm:booking",
      title: "New booking",
      body: `${client.name} booked a unit in ${project.name}.`,
      localize: (t) => ({
        title: t("New booking"),
        body: t("{name} booked a unit in {project}.", { name: client.name, project: project.name }),
      }),
      data: { eventId: `${String(id)}:booked`, reservationId: String(id) },
      link: `${SALES_PATH}/bookings/${String(id)}`,
      channels: ["in-app"],
    });
  }
  if (client.userId) {
    await notifyUser(client.userId, {
      type: "development:reservation",
      title: "Reservation confirmed",
      body: `Your home in ${project.name} is booked. Your payment plan is on your Purchases page.`,
      localize: (t) => ({
        title: t("Reservation confirmed"),
        body: t("Your home in {project} is booked. Your payment plan is on your Purchases page.", {
          project: project.name,
        }),
      }),
      data: { eventId: `${String(id)}:confirmed`, reservationId: String(id) },
      link: PURCHASES_PATH,
      channels: ["in-app", "email"],
    });
  }
  return { id: String(id) };
}

/**
 * Work that follows any booking (team or marketplace): the client's lead moves
 * to Booked and the booking's commission step is earned. Both are best-effort
 * and never undo the booking.
 */
export async function afterBooking(reservationId: string): Promise<void> {
  const hooks = await import("@/lib/crm/hooks");
  await hooks.onBooked(reservationId).catch((error: unknown) => {
    console.error("[crm] after booking", error);
  });
}

// ------------------------------------------------------------------ one booking

interface BookingRow {
  _id: unknown;
  developmentId: string;
  propertyId: string;
  unitId: string;
  developerId: string;
  buyerUserId?: string;
  clientId?: string;
  status: string;
  price: number;
  listPrice?: number;
  agentUserId?: string;
  brokerUserId?: string;
  createdByUserId?: string;
  instalments: {
    number: number;
    label?: string;
    dueDate: Date;
    amount: number;
    paidAmount: number;
    payments: unknown[];
  }[];
  scheduleHistory?: unknown[];
  agreementSignedAt?: Date | null;
}

/** A booking the actor may see: the developer and "all clients" staff, else their own. */
export async function loadBooking(actor: CrmActor, id: string): Promise<BookingRow> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new CrmError("Booking not found", 404);
  const row = (await Reservation.findOne({
    _id: id,
    developerId: actor.developerId,
  }).lean()) as BookingRow | null;
  if (!row) throw new CrmError("Booking not found", 404);
  if (actor.kind === "broker") {
    if (row.brokerUserId !== actor.userId) throw new CrmError("Booking not found", 404);
  } else if (!can(actor, "clients_all") && !seesMoney(actor) && !seesBooking(actor.userId, row)) {
    throw new CrmError("Booking not found", 404);
  }
  return row;
}

function seesBooking(userId: string, row: BookingRow): boolean {
  return row.agentUserId === userId || row.createdByUserId === userId;
}

/** Records the signed sale agreement: the unit is Sold (client decision). */
export async function signAgreement(
  actor: CrmActor,
  input: { id: string; signedOn: Date },
): Promise<void> {
  requireCan(actor, "documents_manage");
  const row = await loadBooking(actor, input.id);
  if (row.status !== "confirmed") throw new CrmError("Only a booked unit can be sold.", 409);
  if (input.signedOn.getTime() > Date.now() + 60_000) {
    throw new CrmError("The date can't be in the future", 400);
  }
  const { markSold } = await import("@/lib/developments");
  await markSold({ id: input.id, developerId: actor.developerId, signedOn: input.signedOn });
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.agreement_signed",
    entityType: "reservation",
    entityId: input.id,
    after: { signedOn: input.signedOn },
  });
}

/** What happens to the money paid when a booking is cancelled, by the project's rule. */
export function cancellationOutcome(
  rule: SalesSettings["cancellation"],
  booking: { price: number; instalments: { number: number; paidAmount: number }[] },
): { outcome: "refund" | "forfeit" | "fee"; paid: number; kept: number; refundDue: number } {
  const paid = MONEY(booking.instalments.reduce((sum, i) => sum + i.paidAmount, 0));
  let kept = 0;
  if (rule.deposit === "forfeit") {
    kept = booking.instalments.find((i) => i.number === 0)?.paidAmount ?? 0;
  } else if (rule.deposit === "fee") {
    kept = (booking.price * rule.feePercent) / 100;
  }
  kept = MONEY(Math.min(paid, Math.max(0, kept)));
  return { outcome: rule.deposit, paid, kept, refundDue: MONEY(paid - kept) };
}

/**
 * Cancels a booking (the developer, or a cancellation the developer approved).
 * The unit is available again; what is kept and what is owed back follow the
 * project's rule, and the developer may set the refund when approving.
 */
export async function cancelBooking(
  developerId: string,
  input: {
    id: string;
    reason: string;
    byUserId: string;
    refundDue?: number;
    approvalId?: string;
  },
): Promise<{ refundDue: number }> {
  await connectToDatabase();
  const row = (await Reservation.findOne({
    _id: input.id,
    developerId,
  }).lean()) as BookingRow | null;
  if (!row) throw new CrmError("Booking not found", 404);
  if (row.status !== "confirmed") throw new CrmError("Only a booked unit can be cancelled.", 409);
  const project = (await Development.findById(row.developmentId).lean()) as ProjectRow | null;
  const computed = cancellationOutcome(settingsOf(project ?? {}).cancellation, row);
  const refundDue =
    input.refundDue === undefined
      ? computed.refundDue
      : MONEY(Math.min(computed.paid, Math.max(0, input.refundDue)));
  const now = new Date();
  const result = await Reservation.updateOne(
    { _id: row._id, status: "confirmed" },
    {
      $set: {
        status: "cancelled",
        closedAt: now,
        closeReason: input.reason,
        cancellation: {
          outcome: computed.outcome,
          paid: computed.paid,
          kept: MONEY(computed.paid - refundDue),
          refundDue,
          refundedAt: refundDue > 0 ? null : now,
          approvalId: input.approvalId ?? "",
        },
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new CrmError("Only a booked unit can be cancelled.", 409);
  await DevelopmentUnit.updateOne(
    { unitId: row.unitId, reservationId: String(row._id) },
    { $set: { saleStatus: "available", buyerUserId: "", reservationId: "" } },
  );
  await recordAudit({
    actor: { userId: input.byUserId, role: "admin" },
    action: "crm.booking_cancelled",
    entityType: "reservation",
    entityId: input.id,
    before: { status: "confirmed" },
    after: { reason: input.reason, ...computed, refundDue, approvalId: input.approvalId ?? "" },
  });
  const hooks = await import("@/lib/crm/hooks");
  await hooks.onCancelled(input.id).catch((error: unknown) => {
    console.error("[crm] after cancel", error);
  });
  if (row.buyerUserId) {
    await notifyUser(row.buyerUserId, {
      type: "development:reservation",
      title: "Reservation cancelled",
      body: input.reason,
      localize: (t) => ({ title: t("Reservation cancelled"), body: input.reason }),
      data: { eventId: `${input.id}:cancelled`, reservationId: input.id },
      link: PURCHASES_PATH,
      channels: ["in-app", "email"],
    });
  }
  return { refundDue };
}

/**
 * Moves a booking to another unit (an approved swap). Paid amounts stay; what
 * is still owed changes by the price difference, spread over the unpaid rows.
 */
export async function swapUnit(
  developerId: string,
  input: { id: string; toUnitId: string; byUserId: string; approvalId?: string },
): Promise<void> {
  await connectToDatabase();
  const row = (await Reservation.findOne({
    _id: input.id,
    developerId,
  }).lean()) as BookingRow | null;
  if (!row) throw new CrmError("Booking not found", 404);
  if (row.status !== "confirmed") throw new CrmError("Only a booked unit can be swapped.", 409);
  if (input.toUnitId === row.unitId) throw new CrmError("Choose a different unit", 400);
  const target = await loadSaleUnit(row.developmentId, input.toUnitId);
  const now = new Date();
  const taken = await DevelopmentUnit.updateOne(
    {
      developmentId: row.developmentId,
      unitId: input.toUnitId,
      $or: [
        ...takeableFilter(now).$or,
        { saleStatus: "held", "hold.clientId": row.clientId ?? "" },
      ],
    },
    {
      $set: {
        saleStatus: "reserved",
        reservationId: String(row._id),
        buyerUserId: row.buyerUserId ?? "",
        hold: CLEAR_HOLD,
      },
    },
  );
  if ((taken?.modifiedCount ?? 0) === 0)
    throw new CrmError("That unit is no longer available.", 409);

  const discount = row.listPrice && row.listPrice > 0 ? 1 - row.price / row.listPrice : 0;
  const newList = target.listPrice || target.price;
  const newPrice = MONEY(newList * (1 - Math.max(0, discount)));
  const paid = MONEY(row.instalments.reduce((sum, i) => sum + i.paidAmount, 0));
  if (newPrice < paid) {
    await DevelopmentUnit.updateOne(
      { unitId: input.toUnitId, reservationId: String(row._id) },
      { $set: { saleStatus: "available", reservationId: "", buyerUserId: "" } },
    );
    throw new CrmError("The buyer has paid more than the new unit's price.", 409);
  }
  const unpaid = row.instalments.filter((i) => i.amount - i.paidAmount > 0.009);
  const owedOld = MONEY(unpaid.reduce((sum, i) => sum + (i.amount - i.paidAmount), 0));
  const owedNew = MONEY(newPrice - paid);
  let next = unpaid.map((i) => ({
    dueDate: i.dueDate,
    label: i.label ?? "",
    amount: owedOld > 0 ? MONEY(((i.amount - i.paidAmount) * owedNew) / owedOld) : 0,
  }));
  if (next.length === 0 && owedNew > 0) {
    next = [{ dueDate: new Date(now.getTime() + 30 * DAY_MS), label: "Balance", amount: owedNew }];
  }
  if (next.length > 0) {
    const given = MONEY(next.slice(0, -1).reduce((sum, i) => sum + i.amount, 0));
    next[next.length - 1].amount = MONEY(owedNew - given);
  }
  const schedule = reviseSchedule(
    row.instalments,
    next.filter((i) => i.amount > 0),
  );
  await Reservation.updateOne(
    { _id: row._id, status: "confirmed", unitId: row.unitId },
    {
      $set: {
        unitId: input.toUnitId,
        price: newPrice,
        listPrice: newList,
        instalments: schedule.map((i) => ({
          ...i,
          payments:
            row.instalments.find((o) => o.number === i.number && i.paidAmount > 0)?.payments ?? [],
        })),
      },
      $push: {
        scheduleHistory: {
          instalments: row.instalments,
          replacedAt: now,
          approvalId: input.approvalId ?? "",
          reason: "Unit swap",
        },
      },
    },
  );
  await DevelopmentUnit.updateOne(
    { unitId: row.unitId, reservationId: String(row._id) },
    { $set: { saleStatus: "available", reservationId: "", buyerUserId: "" } },
  );
  await recordAudit({
    actor: { userId: input.byUserId, role: "admin" },
    action: "crm.unit_swapped",
    entityType: "reservation",
    entityId: input.id,
    before: { unitId: row.unitId, price: row.price },
    after: { unitId: input.toUnitId, price: newPrice, approvalId: input.approvalId ?? "" },
  });
}

/**
 * A revised payment schedule (the developer approved it): paid parts stay,
 * the old schedule is kept as history (client decision).
 */
export async function reviseBookingSchedule(
  developerId: string,
  input: {
    id: string;
    rows: { dueDate: Date; amount: number; label?: string }[];
    byUserId: string;
    approvalId?: string;
    reason?: string;
  },
): Promise<void> {
  await connectToDatabase();
  const row = (await Reservation.findOne({
    _id: input.id,
    developerId,
  }).lean()) as BookingRow | null;
  if (!row) throw new CrmError("Booking not found", 404);
  if (row.status !== "confirmed" && row.status !== "sold") {
    throw new CrmError("This booking can't be changed now.", 409);
  }
  let schedule: ReturnType<typeof reviseSchedule>;
  try {
    schedule = reviseSchedule(row.instalments, input.rows);
  } catch (error) {
    if (error instanceof PlanError) throw new CrmError(error.message, 400);
    throw error;
  }
  const result = await Reservation.updateOne(
    { _id: row._id, updatedAt: (row as { updatedAt?: Date }).updatedAt },
    {
      $set: {
        instalments: schedule.map((i) => ({
          ...i,
          payments:
            row.instalments.find((o) => o.number === i.number && i.paidAmount > 0)?.payments ?? [],
        })),
      },
      $push: {
        scheduleHistory: {
          instalments: row.instalments,
          replacedAt: new Date(),
          approvalId: input.approvalId ?? "",
          reason: input.reason ?? "",
        },
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new CrmError("The plan changed while you were saving. Try again.", 409);
  }
  await recordAudit({
    actor: { userId: input.byUserId, role: "admin" },
    action: "crm.schedule_revised",
    entityType: "reservation",
    entityId: input.id,
    before: { instalments: row.instalments.map((i) => ({ n: i.number, amount: i.amount })) },
    after: { rows: input.rows.length, approvalId: input.approvalId ?? "" },
  });
}

/** Developer: commission shares for staff and at most one broker; they add up to 100. */
export async function setSplits(
  actor: CrmActor,
  input: { id: string; splits: { userId: string; kind: "staff" | "broker"; share: number }[] },
): Promise<void> {
  requireDeveloper(actor);
  const row = await loadBooking(actor, input.id);
  const brokers = input.splits.filter((s) => s.kind === "broker");
  if (brokers.length > 1) throw new CrmError("Only one broker can be credited.", 400);
  const total = input.splits.reduce((sum, s) => sum + s.share, 0);
  if (input.splits.length > 0 && Math.abs(total - 100) > 0.001) {
    throw new CrmError("The shares must add up to 100%", 400);
  }
  if (brokers[0]) {
    const onProject = await DevelopmentBroker.exists({
      developmentId: row.developmentId,
      brokerUserId: brokers[0].userId,
      status: "active",
    });
    if (!onProject) throw new CrmError("That broker does not sell this project.", 400);
  }
  for (const s of input.splits.filter((x) => x.kind === "staff")) {
    await checkAgent(actor.developerId, s.userId);
  }
  await Reservation.updateOne(
    { _id: row._id },
    {
      $set: {
        splits: input.splits,
        brokerUserId: brokers[0]?.userId ?? "",
        agentUserId: input.splits.find((s) => s.kind === "staff")?.userId ?? row.agentUserId ?? "",
      },
    },
  );
  await recordAudit({
    actor: { userId: actor.userId, role: "admin" },
    action: "crm.splits_set",
    entityType: "reservation",
    entityId: input.id,
    after: { splits: input.splits },
  });
  const hooks = await import("@/lib/crm/hooks");
  await hooks.onSplitsSet(input.id).catch((error: unknown) => {
    console.error("[crm] after splits", error);
  });
}

// ------------------------------------------------------------------ the booking timer

/**
 * Daily: bookings past the agreement date without a signed agreement are
 * flagged to the developer and finance (never cancelled; client decision).
 */
export async function flagLateAgreements(now: Date): Promise<{ flagged: number }> {
  await connectToDatabase();
  const late = (await Reservation.find({
    status: "confirmed",
    agreementSignedAt: null,
    agreementFlaggedAt: null,
    agreementDueAt: { $ne: null, $lte: now },
  })
    .select("_id developerId developmentId clientId")
    .limit(500)
    .lean()) as { _id: unknown; developerId: string; developmentId: string; clientId?: string }[];
  const { salesStaffWith } = await import("@/lib/crm/team");
  let flagged = 0;
  for (const row of late) {
    const claimed = await Reservation.updateOne(
      { _id: row._id, agreementFlaggedAt: null },
      { $set: { agreementFlaggedAt: now } },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) continue;
    flagged += 1;
    const [project, client] = await Promise.all([
      Development.findById(row.developmentId).select("name").lean() as Promise<{
        name?: string;
      } | null>,
      row.clientId && Types.ObjectId.isValid(row.clientId)
        ? (SalesClient.findById(row.clientId).select("name").lean() as Promise<{
            name?: string;
          } | null>)
        : Promise.resolve(null),
    ]);
    const name = client?.name ?? "A buyer";
    const projectName = project?.name ?? "";
    const recipients = [row.developerId, ...(await salesStaffWith(row.developerId, "money_view"))];
    for (const userId of new Set(recipients)) {
      await notifyUser(userId, {
        type: "crm:booking",
        title: "Agreement overdue",
        body: `${name} (${projectName}) has not signed the sale agreement by the due date.`,
        localize: (t) => ({
          title: t("Agreement overdue"),
          body: t("{name} ({project}) has not signed the sale agreement by the due date.", {
            name,
            project: projectName,
          }),
        }),
        data: { eventId: `${String(row._id)}:agreement-late`, reservationId: String(row._id) },
        link: `${SALES_PATH}/bookings/${String(row._id)}`,
        channels: ["in-app", "email"],
      });
    }
  }
  return { flagged };
}
