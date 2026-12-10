import { ADMIN_ACTIONS } from "@/lib/authorization-policy";
import { textAndNameReasons } from "@/lib/listing-check/rules";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { isHomeSeeker } from "@/lib/roles";
import { isPropertyImageUrl } from "@/lib/upload-rules";
import { ownerCanPublish } from "@/lib/verification-server";
import {
  Development,
  DevelopmentBroker,
  DevelopmentUnit,
  type PaymentMethod,
  ProgressUpdate,
  Reservation,
} from "@/models/Development";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { Property } from "@/models/Property";
import { Tenant } from "@/models/Tenant";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

/**
 * Developers (client decision 2026-12-03): projects with a price list on the
 * Marketplace as New developments, reservations with a booking deposit,
 * instalment plans, progress updates for buyers, several brokers per project
 * (one credited per unit sale) and handover of the building to an owner.
 * Every payment is recorded here but made outside the platform.
 */

export class DevelopmentError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reasons?: { code: string; field?: string }[],
  ) {
    super(message);
    this.name = "DevelopmentError";
  }
}

export const DEVELOPMENT_PATH = "/dashboard/admin/developments";
export const PURCHASES_PATH = "/dashboard/member/purchases";
const MONEY = (value: number) => Math.round(value * 100) / 100;

interface DevelopmentRow {
  _id: unknown;
  developerId: string;
  propertyId: string;
  name: string;
  description?: string;
  location?: string;
  photos?: string[];
  status: string;
  deposit: { kind: "fixed" | "percent"; value: number };
  plan: { instalments: number; everyMonths: number };
  handedOverTo?: string;
  sales?: Record<string, never> | null;
}

interface ReservationRow {
  _id: unknown;
  developmentId: string;
  propertyId: string;
  unitId: string;
  developerId: string;
  buyerUserId: string;
  status: string;
  price: number;
  brokerUserId?: string;
  depositAmount: number;
  createdAt?: Date;
  instalments: {
    number: number;
    dueDate: Date;
    amount: number;
    paidAmount: number;
    payments: { amount: number; paidOn: Date }[];
  }[];
}

function isDuplicateKey(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { code?: number }).code === 11000);
}

async function requireDeveloper(userId: string) {
  await connectToDatabase();
  const user = (await User.findById(userId).select("role accountType isActive").lean()) as {
    role?: string;
    accountType?: string;
    isActive?: boolean;
  } | null;
  if (!user?.isActive || user.role !== "admin" || user.accountType !== "developer") {
    throw new DevelopmentError("Only developer accounts can do this.", 403);
  }
}

async function loadOwn(id: string, developerId: string): Promise<DevelopmentRow> {
  await connectToDatabase();
  const row = (await Development.findOne({ _id: id, developerId }).lean()) as DevelopmentRow | null;
  if (!row) throw new DevelopmentError("Project not found", 404);
  return row;
}

async function unitLabel(unitId: string): Promise<string> {
  const unit = (await Unit.findById(unitId).select("name blockName").lean()) as {
    name?: string;
    blockName?: string;
  } | null;
  if (!unit) return "a unit";
  return unit.blockName ? `${unit.name} · ${unit.blockName}` : (unit.name ?? "a unit");
}

// ---------------------------------------------------------------- projects

export interface DevelopmentInput {
  name: string;
  description?: string;
  location?: string;
  photos?: string[];
  expectedCompletion?: Date | null;
  deposit?: { kind: "fixed" | "percent"; value: number };
  plan?: { instalments: number; everyMonths: number };
}

function checkPhotos(photos: string[] | undefined) {
  for (const photo of photos ?? []) {
    if (!isPropertyImageUrl(photo)) {
      throw new DevelopmentError("Photos must be uploaded through the app", 400);
    }
  }
}

export async function createDevelopment(
  developerId: string,
  input: DevelopmentInput & { propertyId: string },
): Promise<{ id: string }> {
  await requireDeveloper(developerId);
  const property = (await Property.findById(input.propertyId)
    .select("ownerId location images")
    .lean()) as { ownerId?: string; location?: string; images?: string[] } | null;
  if (!property || property.ownerId !== developerId) {
    throw new DevelopmentError("Choose one of your own properties", 404);
  }
  checkPhotos(input.photos);
  try {
    const created = (await Development.create({
      developerId,
      propertyId: input.propertyId,
      name: input.name,
      description: input.description ?? "",
      location: input.location || property.location || "",
      // The property's own photos unless others are given.
      photos: input.photos?.length
        ? input.photos
        : (property.images ?? []).filter(isPropertyImageUrl).slice(0, 30),
      expectedCompletion: input.expectedCompletion ?? null,
      ...(input.deposit ? { deposit: input.deposit } : {}),
      ...(input.plan ? { plan: input.plan } : {}),
    })) as { _id: unknown };
    return { id: String(created._id) };
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new DevelopmentError("This property already has a project.", 409);
    }
    throw error;
  }
}

export async function updateDevelopment(
  id: string,
  developerId: string,
  input: Partial<DevelopmentInput>,
): Promise<void> {
  const row = await loadOwn(id, developerId);
  if (row.status === "handed_over")
    throw new DevelopmentError("This project was handed over.", 409);
  checkPhotos(input.photos);
  const set: Record<string, unknown> = {};
  for (const key of [
    "name",
    "description",
    "location",
    "photos",
    "expectedCompletion",
    "deposit",
    "plan",
  ] as const) {
    if (input[key] !== undefined) set[key] = input[key];
  }
  // A live project whose words changed goes back through the name and text rules.
  if (row.status === "selling" && (set.name || set.description || set.location)) {
    const reasons = textAndNameReasons({
      name: String(set.name ?? row.name),
      description: String(set.description ?? row.description ?? ""),
      location: String(set.location ?? row.location ?? ""),
    });
    if (reasons.length > 0) {
      set.status = "draft";
      set.checkReasons = reasons;
    }
  }
  await Development.updateOne({ _id: id }, { $set: set });
}

/** Sets the price of each unit for sale. Reserved and sold units keep their price. */
export async function setPrices(
  id: string,
  developerId: string,
  prices: { unitId: string; price: number | null }[],
): Promise<void> {
  const row = await loadOwn(id, developerId);
  const units = (await Unit.find({
    _id: { $in: prices.map((p) => p.unitId) },
    propertyId: row.propertyId,
    deletedAt: null,
  })
    .select("_id")
    .lean()) as { _id: unknown }[];
  const valid = new Set(units.map((u) => String(u._id)));
  for (const { unitId, price } of prices) {
    if (!valid.has(unitId)) throw new DevelopmentError("A unit is not in this project", 400);
    const existing = (await DevelopmentUnit.findOne({ unitId }).lean()) as {
      saleStatus?: string;
    } | null;
    if (existing && existing.saleStatus !== "available") continue;
    if (price === null) {
      await DevelopmentUnit.deleteOne({ unitId, saleStatus: "available" });
      continue;
    }
    if (!Number.isFinite(price) || price < 1) throw new DevelopmentError("Enter a price", 400);
    await DevelopmentUnit.updateOne(
      { unitId },
      {
        $set: { price: MONEY(price), listPrice: MONEY(price) },
        $setOnInsert: {
          developmentId: id,
          propertyId: row.propertyId,
          unitId,
          saleStatus: "available",
        },
      },
      { upsert: true },
    );
  }
}

/**
 * Puts the project on the Marketplace: the developer must be verified, the
 * name and text pass the automatic rules, and at least one unit has a price.
 */
export async function publishDevelopment(id: string, developerId: string): Promise<void> {
  const row = await loadOwn(id, developerId);
  if (row.status === "handed_over")
    throw new DevelopmentError("This project was handed over.", 409);
  if (!(await ownerCanPublish(developerId))) {
    throw new DevelopmentError(
      "Verify your account before anything goes public. Send your documents in Settings, Identity & verification.",
      403,
    );
  }
  const reasons = textAndNameReasons({
    name: row.name,
    description: row.description ?? "",
    location: row.location ?? "",
  });
  if (reasons.length > 0) {
    await Development.updateOne({ _id: id }, { $set: { checkReasons: reasons } });
    throw new DevelopmentError("Fix what the check found, then publish again.", 400, reasons);
  }
  if ((row.photos ?? []).length === 0) {
    throw new DevelopmentError("Add at least one photo", 400);
  }
  const priced = await DevelopmentUnit.countDocuments({ developmentId: id });
  if (priced === 0) throw new DevelopmentError("Give at least one unit a price", 400);
  await Development.updateOne(
    { _id: id },
    {
      $set: {
        status: row.status === "completed" ? "completed" : "selling",
        checkReasons: [],
        publishedAt: new Date(),
      },
    },
  );
}

export async function setDevelopmentStatus(
  id: string,
  developerId: string,
  status: "draft" | "completed",
): Promise<void> {
  const row = await loadOwn(id, developerId);
  if (row.status === "handed_over")
    throw new DevelopmentError("This project was handed over.", 409);
  await Development.updateOne({ _id: id }, { $set: { status } });
}

// ---------------------------------------------------------------- reservations

export async function requestReservation(input: {
  developmentId: string;
  unitId: string;
  buyerUserId: string;
  message?: string;
}): Promise<{ id: string }> {
  await connectToDatabase();
  const buyer = (await User.findById(input.buyerUserId).select("role isActive name").lean()) as {
    role?: string;
    isActive?: boolean;
    name?: string;
  } | null;
  if (!buyer?.isActive || !isHomeSeeker(buyer.role)) {
    throw new DevelopmentError("Sign in with a member account to reserve a home.", 403);
  }
  const dev = (await Development.findOne({
    _id: input.developmentId,
    status: { $in: ["selling", "completed"] },
  }).lean()) as DevelopmentRow | null;
  if (!dev) throw new DevelopmentError("Project not found", 404);
  const unit = (await DevelopmentUnit.findOne({
    unitId: input.unitId,
    developmentId: input.developmentId,
  }).lean()) as { price: number; saleStatus: string } | null;
  if (unit?.saleStatus !== "available") {
    throw new DevelopmentError("This home is no longer available.", 409);
  }
  let created: { _id: unknown };
  try {
    created = (await Reservation.create({
      developmentId: input.developmentId,
      propertyId: dev.propertyId,
      unitId: input.unitId,
      developerId: dev.developerId,
      buyerUserId: input.buyerUserId,
      price: unit.price,
      message: input.message ?? "",
    })) as { _id: unknown };
  } catch (error) {
    if (isDuplicateKey(error)) throw new DevelopmentError("You already asked for this home.", 409);
    throw error;
  }
  const id = String(created._id);
  const home = await unitLabel(input.unitId);
  const buyerName = buyer.name?.trim() || "A buyer";
  await notifyUser(dev.developerId, {
    type: "development:reservation",
    title: "Reservation request",
    body: `${buyerName} asked to reserve ${home} in ${dev.name}.`,
    localize: (t) => ({
      title: t("Reservation request"),
      body: t("{name} asked to reserve {home} in {project}.", {
        name: buyerName,
        home,
        project: dev.name,
      }),
    }),
    data: { eventId: `${id}:requested`, reservationId: id },
    link: DEVELOPMENT_PATH,
    channels: ["in-app", "email"],
  });
  return { id };
}

async function loadReservation(id: string, developerId: string): Promise<ReservationRow> {
  await connectToDatabase();
  const row = (await Reservation.findOne({ _id: id, developerId }).lean()) as ReservationRow | null;
  if (!row) throw new DevelopmentError("Reservation not found", 404);
  return row;
}

/** The deposit, then the plan's instalments for the rest, every N months from next month. */
export function buildInstalments(
  price: number,
  dev: {
    deposit: { kind: "fixed" | "percent"; value: number };
    plan: { instalments: number; everyMonths: number };
  },
  start: Date,
) {
  const deposit = MONEY(
    Math.min(
      price,
      dev.deposit.kind === "fixed" ? dev.deposit.value : (price * dev.deposit.value) / 100,
    ),
  );
  const rest = MONEY(price - deposit);
  const count = Math.max(1, Math.floor(dev.plan.instalments));
  const each = Math.floor((rest / count) * 100) / 100;
  const rows = [{ number: 0, dueDate: start, amount: deposit, paidAmount: 0, payments: [] }];
  for (let n = 1; n <= count && rest > 0; n += 1) {
    const due = new Date(start);
    due.setUTCMonth(due.getUTCMonth() + n * Math.max(1, dev.plan.everyMonths));
    // The last instalment takes the rounding remainder, so the plan adds up exactly.
    const amount = n === count ? MONEY(rest - each * (count - 1)) : each;
    rows.push({ number: n, dueDate: due, amount, paidAmount: 0, payments: [] });
  }
  return { deposit, instalments: rows };
}

export async function confirmReservation(input: {
  id: string;
  developerId: string;
  brokerUserId?: string;
}): Promise<void> {
  const row = await loadReservation(input.id, input.developerId);
  if (row.status !== "requested")
    throw new DevelopmentError("This request is no longer open.", 409);
  const dev = (await Development.findById(row.developmentId).lean()) as DevelopmentRow | null;
  if (!dev) throw new DevelopmentError("Project not found", 404);
  if (input.brokerUserId) {
    const onProject = await DevelopmentBroker.exists({
      developmentId: row.developmentId,
      brokerUserId: input.brokerUserId,
      status: "active",
    });
    if (!onProject) throw new DevelopmentError("That broker does not sell this project.", 400);
  }
  // Take the unit first: two confirmations of the same home never both win.
  const taken = await DevelopmentUnit.updateOne(
    { unitId: row.unitId, saleStatus: "available" },
    {
      $set: {
        saleStatus: "reserved",
        buyerUserId: row.buyerUserId,
        reservationId: String(row._id),
      },
    },
  );
  if ((taken?.modifiedCount ?? 0) === 0) {
    throw new DevelopmentError("This home is no longer available.", 409);
  }
  const now = new Date();
  const { deposit, instalments } = buildInstalments(row.price, dev, now);
  const { clientForMember } = await import("@/lib/crm/clients");
  const { settingsOf, defaultSplits } = await import("@/lib/crm/stock");
  try {
    const client = await clientForMember(row.developerId, row.buyerUserId);
    const brokerUserId = input.brokerUserId ?? "";
    await Reservation.updateOne(
      { _id: row._id, status: "requested" },
      {
        $set: {
          status: "confirmed",
          confirmedAt: now,
          depositAmount: deposit,
          instalments: instalments.map((i) => ({ ...i, label: i.number === 0 ? "Deposit" : "" })),
          brokerUserId,
          splits: defaultSplits("", brokerUserId),
          clientId: String(client._id),
          listPrice: row.price,
          planType: "instalments",
          agreementDueAt: new Date(now.getTime() + settingsOf(dev).agreementDays * DAY_MS),
        },
      },
    );
  } catch (error) {
    await DevelopmentUnit.updateOne(
      { unitId: row.unitId, reservationId: String(row._id) },
      { $set: { saleStatus: "available", buyerUserId: "", reservationId: "" } },
    );
    throw error;
  }

  const { afterBooking } = await import("@/lib/crm/stock");
  await afterBooking(String(row._id));

  // Other requests for the same home are declined, with a note (decision TEN-4 spirit).
  const others = (await Reservation.find({
    unitId: row.unitId,
    status: "requested",
    _id: { $ne: row._id },
  })
    .select("_id buyerUserId")
    .lean()) as { _id: unknown; buyerUserId: string }[];
  const home = await unitLabel(row.unitId);
  for (const other of others) {
    await Reservation.updateOne(
      { _id: other._id, status: "requested" },
      {
        $set: {
          status: "declined",
          closedAt: new Date(),
          closeReason: "Reserved by another buyer",
        },
      },
    );
    await notifyUser(other.buyerUserId, {
      type: "development:reservation",
      title: "Home no longer available",
      body: `${home} in ${dev.name} was reserved by another buyer.`,
      localize: (t) => ({
        title: t("Home no longer available"),
        body: t("{home} in {project} was reserved by another buyer.", { home, project: dev.name }),
      }),
      data: { eventId: `${String(other._id)}:declined`, reservationId: String(other._id) },
      link: PURCHASES_PATH,
      channels: ["in-app", "email"],
    });
  }

  await notifyUser(row.buyerUserId, {
    type: "development:reservation",
    title: "Reservation confirmed",
    body: `${home} in ${dev.name} is reserved for you. Your payment plan is on your Purchases page.`,
    localize: (t) => ({
      title: t("Reservation confirmed"),
      body: t(
        "{home} in {project} is reserved for you. Your payment plan is on your Purchases page.",
        {
          home,
          project: dev.name,
        },
      ),
    }),
    data: { eventId: `${String(row._id)}:confirmed`, reservationId: String(row._id) },
    link: PURCHASES_PATH,
    channels: ["in-app", "email"],
  });
}

/** Developer declines a request, or cancels a confirmed reservation (the unit is free again). */
export async function closeReservation(input: {
  id: string;
  developerId: string;
  reason: string;
}): Promise<void> {
  const row = await loadReservation(input.id, input.developerId);
  if (row.status !== "requested" && row.status !== "confirmed") {
    throw new DevelopmentError("This reservation can't be changed now.", 409);
  }
  if (row.status === "confirmed") {
    const { cancelBooking } = await import("@/lib/crm/stock");
    await cancelBooking(input.developerId, {
      id: input.id,
      reason: input.reason,
      byUserId: input.developerId,
    });
    return;
  }
  const next = "declined";
  const result = await Reservation.updateOne(
    { _id: row._id, status: row.status },
    { $set: { status: next, closedAt: new Date(), closeReason: input.reason } },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new DevelopmentError("This reservation can't be changed now.", 409);
  const home = await unitLabel(row.unitId);
  if (!row.buyerUserId) return;
  await notifyUser(row.buyerUserId, {
    type: "development:reservation",
    title: "Reservation not accepted",
    body: `${home}: ${input.reason}`,
    localize: (t) => ({
      title: t("Reservation not accepted"),
      body: `${home}: ${input.reason}`,
    }),
    data: { eventId: `${String(row._id)}:${next}`, reservationId: String(row._id) },
    link: PURCHASES_PATH,
    channels: ["in-app", "email"],
  });
}

/** The developer records a payment against an instalment (made outside the platform). */
export async function recordInstalmentPayment(input: {
  id: string;
  developerId: string;
  number: number;
  amount: number;
  paidOn: Date;
  method: PaymentMethod;
  reference?: string;
  /** Who recorded it (finance staff); the developer when not given. */
  recordedByUserId?: string;
  receiptId?: string;
}): Promise<{ paidInFull: boolean }> {
  const row = await loadReservation(input.id, input.developerId);
  if (row.status !== "confirmed")
    throw new DevelopmentError("Only a confirmed reservation takes payments.", 409);
  const instalment = row.instalments.find((i) => i.number === input.number);
  if (!instalment) throw new DevelopmentError("Instalment not found", 404);
  const now = new Date();
  if (input.paidOn.getTime() > now.getTime() + 60_000) {
    throw new DevelopmentError("The date can't be in the future", 400);
  }
  if (row.createdAt && input.paidOn.getTime() < new Date(row.createdAt).getTime() - 86_400_000) {
    throw new DevelopmentError("The date can't be before the reservation", 400);
  }
  const left = MONEY(instalment.amount - instalment.paidAmount);
  if (input.amount <= 0 || input.amount > left + 0.001) {
    throw new DevelopmentError("The amount is more than what is left on this instalment", 400);
  }
  const updated = await Reservation.updateOne(
    {
      _id: row._id,
      status: "confirmed",
      "instalments.number": input.number,
      "instalments.paidAmount": instalment.paidAmount,
    },
    {
      $inc: { "instalments.$.paidAmount": MONEY(input.amount) },
      $push: {
        "instalments.$.payments": {
          amount: MONEY(input.amount),
          paidOn: input.paidOn,
          method: input.method,
          reference: input.reference ?? "",
          receiptId: input.receiptId ?? "",
          recordedByUserId: input.recordedByUserId ?? input.developerId,
        },
      },
    },
  );
  if ((updated?.modifiedCount ?? 0) === 0) {
    throw new DevelopmentError("The plan changed while you were saving. Try again.", 409);
  }
  const fresh = (await Reservation.findById(row._id).lean()) as ReservationRow;
  const owing = fresh.instalments.reduce((sum, i) => sum + Math.max(0, i.amount - i.paidAmount), 0);
  // Fully paid is recorded; the unit is Sold only at the signed agreement (client decision).
  const paidInFull = owing <= 0.001;
  if (paidInFull) {
    await Reservation.updateOne(
      { _id: row._id, paidInFullAt: null },
      { $set: { paidInFullAt: now } },
    );
  }
  const { onPayment } = await import("@/lib/crm/hooks");
  await onPayment(String(row._id)).catch((error: unknown) => console.error("[crm] payment", error));
  return { paidInFull };
}

/**
 * The signed sale agreement is recorded: the unit is Sold (client decision
 * 2026-12-10). Commission steps are earned by the CRM (lib/crm/commission).
 */
export async function markSold(input: {
  id: string;
  developerId: string;
  signedOn?: Date;
}): Promise<void> {
  const row = await loadReservation(input.id, input.developerId);
  if (row.status !== "confirmed")
    throw new DevelopmentError("Only a confirmed reservation can be sold.", 409);
  const now = new Date();
  const result = await Reservation.updateOne(
    { _id: row._id, status: "confirmed" },
    { $set: { status: "sold", soldAt: now, agreementSignedAt: input.signedOn ?? now } },
  );
  if ((result?.modifiedCount ?? 0) === 0) return;
  await DevelopmentUnit.updateOne(
    { unitId: row.unitId, reservationId: String(row._id) },
    { $set: { saleStatus: "sold", soldAt: now } },
  );
  const dev = (await Development.findById(row.developmentId).select("name").lean()) as {
    name?: string;
  } | null;
  const home = await unitLabel(row.unitId);
  const { onSold } = await import("@/lib/crm/hooks");
  await onSold(String(row._id)).catch((error: unknown) => console.error("[crm] sold", error));
  if (!row.buyerUserId) return;
  await notifyUser(row.buyerUserId, {
    type: "development:reservation",
    title: "Your home is sold to you",
    body: `${home} in ${dev?.name ?? "the project"} is marked sold to you.`,
    localize: (t) => ({
      title: t("Your home is sold to you"),
      body: t("{home} in {project} is marked sold to you.", {
        home,
        project: dev?.name ?? t("the project"),
      }),
    }),
    data: { eventId: `${String(row._id)}:sold`, reservationId: String(row._id) },
    link: PURCHASES_PATH,
    channels: ["in-app", "email"],
  });
}

// ---------------------------------------------------------------- updates, brokers

export async function addProgressUpdate(input: {
  developmentId: string;
  developerId: string;
  title: string;
  body?: string;
  photos?: string[];
}): Promise<{ id: string; notified: number }> {
  const dev = await loadOwn(input.developmentId, input.developerId);
  checkPhotos(input.photos);
  const created = (await ProgressUpdate.create({
    developmentId: input.developmentId,
    developerId: input.developerId,
    title: input.title,
    body: input.body ?? "",
    photos: input.photos ?? [],
  })) as { _id: unknown };
  const buyers = (await Reservation.find({
    developmentId: input.developmentId,
    status: { $in: ["confirmed", "sold"] },
  })
    .select("buyerUserId")
    .lean()) as { buyerUserId: string }[];
  const ids = [...new Set(buyers.map((b) => b.buyerUserId).filter(Boolean))];
  for (const buyerId of ids) {
    await notifyUser(buyerId, {
      type: "development:update",
      title: `${dev.name}: ${input.title}`,
      body: (input.body ?? "").slice(0, 300),
      data: { eventId: `${String(created._id)}:${buyerId}`, developmentId: input.developmentId },
      link: PURCHASES_PATH,
      channels: ["in-app", "email"],
    });
  }
  return { id: String(created._id), notified: ids.length };
}

export async function addProjectBroker(input: {
  developmentId: string;
  developerId: string;
  brokerUserId: string;
  commissionPercent: number;
}): Promise<void> {
  const dev = await loadOwn(input.developmentId, input.developerId);
  const broker = (await User.findById(input.brokerUserId).select("role isActive").lean()) as {
    role?: string;
    isActive?: boolean;
  } | null;
  if (!broker?.isActive || broker.role !== "broker") {
    throw new DevelopmentError("No broker account was found for that contact.", 404);
  }
  try {
    await DevelopmentBroker.create({ ...input });
  } catch (error) {
    if (isDuplicateKey(error))
      throw new DevelopmentError("This broker already sells this project.", 409);
    throw error;
  }
  await notifyUser(input.brokerUserId, {
    type: "development:broker",
    title: "You can sell a new development",
    body: `You were added as a broker for ${dev.name} at ${input.commissionPercent}% commission.`,
    localize: (t) => ({
      title: t("You can sell a new development"),
      body: t("You were added as a broker for {project} at {rate}% commission.", {
        project: dev.name,
        rate: String(input.commissionPercent),
      }),
    }),
    data: { eventId: `${input.developmentId}:${input.brokerUserId}:added` },
    link: "/dashboard/broker/developments",
    channels: ["in-app", "email"],
  });
}

export async function endProjectBroker(input: {
  developmentId: string;
  developerId: string;
  brokerUserId: string;
}): Promise<void> {
  await loadOwn(input.developmentId, input.developerId);
  await DevelopmentBroker.updateOne(
    { developmentId: input.developmentId, brokerUserId: input.brokerUserId, status: "active" },
    { $set: { status: "ended" } },
  );
}

// ---------------------------------------------------------------- handover

async function handoverBlockers(dev: DevelopmentRow): Promise<void> {
  const [open, tenants] = await Promise.all([
    Reservation.exists({
      developmentId: String(dev._id),
      status: { $in: ["requested", "confirmed"] },
    }),
    Tenant.exists({ propertyId: dev.propertyId, deletedAt: null }),
  ]);
  if (open) throw new DevelopmentError("Finish or close every open reservation first.", 409);
  if (tenants) throw new DevelopmentError("The building still has tenants. Move them first.", 409);
}

/**
 * Offers the whole building to an owner account (decision 2026-12-03). Nothing
 * moves until that owner accepts. Only once nothing is in progress: no open
 * reservation and no tenants. To have it run for them instead, the developer
 * appoints a property manager on the Management page.
 */
export async function offerHandover(input: {
  developmentId: string;
  developerId: string;
  newOwnerId: string;
}): Promise<void> {
  const dev = await loadOwn(input.developmentId, input.developerId);
  if (dev.status === "handed_over")
    throw new DevelopmentError("This project was handed over.", 409);
  if (input.newOwnerId === input.developerId) {
    throw new DevelopmentError("Choose another owner account.", 400);
  }
  const owner = (await User.findById(input.newOwnerId).select("role isActive").lean()) as {
    role?: string;
    isActive?: boolean;
  } | null;
  if (!owner?.isActive || owner.role !== "admin") {
    throw new DevelopmentError("No owner account was found for that contact.", 404);
  }
  await handoverBlockers(dev);
  await Development.updateOne(
    { _id: input.developmentId },
    { $set: { handedOverTo: input.newOwnerId, handedOverAt: null } },
  );
  await notifyUser(input.newOwnerId, {
    type: "development:handover",
    title: "A building is offered to you",
    body: `The developer of ${dev.name} wants to hand the building over to you. Accept it on your Management page.`,
    localize: (t) => ({
      title: t("A building is offered to you"),
      body: t(
        "The developer of {project} wants to hand the building over to you. Accept it on your Management page.",
        { project: dev.name },
      ),
    }),
    data: {
      eventId: `${input.developmentId}:${input.newOwnerId}:offered`,
      developmentId: input.developmentId,
    },
    link: "/dashboard/admin/management",
    channels: ["in-app", "email"],
  });
}

/** Handovers waiting for this owner. */
export async function handoversFor(ownerId: string) {
  await connectToDatabase();
  const rows = (await Development.find({
    handedOverTo: ownerId,
    status: { $ne: "handed_over" },
  })
    .select("name location developerId")
    .lean()) as { _id: unknown; name: string; location?: string; developerId: string }[];
  const developers = (await User.find({ _id: { $in: rows.map((r) => r.developerId) } })
    .select("name")
    .lean()) as { _id: unknown; name?: string }[];
  const names = new Map(developers.map((d) => [String(d._id), d.name ?? ""]));
  return rows.map((r) => ({
    id: String(r._id),
    name: r.name,
    location: r.location ?? "",
    developerName: names.get(r.developerId) ?? "",
  }));
}

/** The new owner declines: the offer is withdrawn. */
export async function declineHandover(developmentId: string, ownerId: string): Promise<void> {
  await connectToDatabase();
  const result = await Development.updateOne(
    { _id: developmentId, handedOverTo: ownerId, status: { $ne: "handed_over" } },
    { $set: { handedOverTo: "" } },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new DevelopmentError("This offer is no longer open.", 404);
}

/** The new owner accepts: they own the building; the developer's access ends. */
export async function acceptHandover(developmentId: string, ownerId: string): Promise<void> {
  await connectToDatabase();
  const dev = (await Development.findOne({
    _id: developmentId,
    handedOverTo: ownerId,
    status: { $ne: "handed_over" },
  }).lean()) as DevelopmentRow | null;
  if (!dev) throw new DevelopmentError("This offer is no longer open.", 404);
  await handoverBlockers(dev);

  const now = new Date();
  const claimed = await Development.updateOne(
    { _id: developmentId, handedOverTo: ownerId, status: { $ne: "handed_over" } },
    { $set: { status: "handed_over", handedOverAt: now } },
  );
  if ((claimed?.modifiedCount ?? 0) === 0)
    throw new DevelopmentError("This offer is no longer open.", 404);
  const moved = await Property.updateOne(
    { _id: dev.propertyId, ownerId: dev.developerId },
    { $set: { ownerId } },
  );
  if ((moved?.modifiedCount ?? 0) === 0) {
    await Development.updateOne(
      { _id: developmentId },
      { $set: { status: dev.status, handedOverAt: null } },
    );
    throw new DevelopmentError("Property not found", 404);
  }
  await Unit.updateMany({ propertyId: dev.propertyId }, { $set: { ownerId } });
  await ManagementAssignment.updateMany(
    {
      propertyId: dev.propertyId,
      principalUserId: dev.developerId,
      status: { $in: ["active", "pending"] },
    },
    {
      $set: {
        status: "revoked",
        revokedAt: now,
        revokedByUserId: ownerId,
        reason: "Building handed over",
      },
    },
  );
  await ManagementAssignment.create({
    principalUserId: ownerId,
    accessRole: "admin",
    scopeType: "property",
    propertyId: dev.propertyId,
    permissions: ADMIN_ACTIONS,
    status: "active",
    grantedByUserId: dev.developerId,
    grantedAt: now,
    acceptedAt: now,
    reason: "Handed over by the developer",
    source: "system",
  });
  await notifyUser(dev.developerId, {
    type: "development:handover",
    title: "Handover accepted",
    body: `${dev.name} now belongs to its new owner.`,
    localize: (t) => ({
      title: t("Handover accepted"),
      body: t("{project} now belongs to its new owner.", { project: dev.name }),
    }),
    data: { eventId: `${developmentId}:handed-over` },
    link: DEVELOPMENT_PATH,
    channels: ["in-app", "email"],
  });
}

// ---------------------------------------------------------------- reminders

const DAY_MS = 86_400_000;

/**
 * Daily: reminds buyers of instalments (decision INV-5 applied to payment
 * plans): 3 days before, on the day, then weekly while unpaid (at most 4).
 * Each reminder is sent once (dedupe key), so a rerun is harmless.
 */
export async function runInstalmentReminders(now: Date): Promise<{ sent: number }> {
  await connectToDatabase();
  const soon = new Date(now.getTime() + 4 * DAY_MS);
  const rows = (await Reservation.find({
    status: "confirmed",
    instalments: { $elemMatch: { dueDate: { $lte: soon } } },
  })
    .select("_id buyerUserId developmentId unitId instalments")
    .limit(2000)
    .lean()) as {
    _id: unknown;
    buyerUserId: string;
    developmentId: string;
    unitId: string;
    instalments: { number: number; dueDate: Date; amount: number; paidAmount: number }[];
  }[];
  const today = Math.floor(now.getTime() / DAY_MS);
  let sent = 0;
  for (const row of rows) {
    // Buyers without an account get reminders from the CRM (lib/crm/reminders).
    if (!row.buyerUserId) continue;
    for (const instalment of row.instalments) {
      const left = MONEY(instalment.amount - instalment.paidAmount);
      if (left <= 0) continue;
      const dueDay = Math.floor(new Date(instalment.dueDate).getTime() / DAY_MS);
      const daysLate = today - dueDay;
      let kind = "";
      if (daysLate === -3) kind = "before";
      else if (daysLate === 0) kind = "due";
      else if (daysLate > 0 && daysLate % 7 === 0 && daysLate / 7 <= 4)
        kind = `late-${daysLate / 7}`;
      if (!kind) continue;
      const amount = left.toLocaleString("en-KE");
      const due = new Date(instalment.dueDate).toISOString().slice(0, 10);
      const late = kind.startsWith("late");
      await notifyUser(row.buyerUserId, {
        type: "development:instalment",
        title: late ? "Instalment overdue" : "Instalment due",
        body: late
          ? `KES ${amount} was due on ${due}. Please pay the developer and keep your reference.`
          : `KES ${amount} is due on ${due}.`,
        localize: (t) => ({
          title: t(late ? "Instalment overdue" : "Instalment due"),
          body: late
            ? t(
                "KES {amount} was due on {date}. Please pay the developer and keep your reference.",
                {
                  amount,
                  date: due,
                },
              )
            : t("KES {amount} is due on {date}.", { amount, date: due }),
        }),
        data: { eventId: `${String(row._id)}:${instalment.number}:${kind}` },
        link: PURCHASES_PATH,
        channels: ["in-app", "email"],
      });
      sent += 1;
    }
  }
  return { sent };
}
