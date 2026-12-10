import { recordAudit } from "@/lib/audit-records";
import { type CrmActor, CrmError, can } from "@/lib/crm/actor";
import { connectToDatabase } from "@/lib/mongoose";
import { normalizeContactPhone, normalizeNewPhone } from "@/lib/user-identity";
import { SalesClient } from "@/models/crm/Sales";
import { Reservation } from "@/models/Development";
import { User } from "@/models/User";

/**
 * Client files (CRM, decision 2026-12-10): one per buyer (person or company)
 * per developer, found by phone so one person never becomes three. The staff
 * member or broker who registers a client first keeps the credit for the
 * project's lead-credit days (90 by default); disputes go to the developer.
 */

export interface ClientRow {
  _id: unknown;
  developerId: string;
  kind: "person" | "company";
  name: string;
  phones: string[];
  email?: string;
  taxPin?: string;
  companyRegNo?: string;
  address?: string;
  country?: string;
  coBuyers?: { name: string; phone?: string; email?: string; relation?: string }[];
  nextOfKin?: { name: string; phone?: string; email?: string; relation?: string } | null;
  userId?: string;
  ownerUserId?: string;
  brokerUserId?: string;
  registeredByUserId?: string;
  creditUntil?: Date | null;
  tags?: string[];
  notes?: string;
  marketingConsent?: boolean;
  identity?: { status: string; documentType?: string; last4?: string; verifiedAt?: Date | null };
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ClientInput {
  kind?: "person" | "company";
  name: string;
  phone: string;
  otherPhones?: string[];
  email?: string;
  taxPin?: string;
  companyRegNo?: string;
  address?: string;
  country?: string;
  coBuyers?: { name: string; phone?: string; email?: string; relation?: string }[];
  nextOfKin?: { name: string; phone?: string; email?: string; relation?: string } | null;
  tags?: string[];
  notes?: string;
  marketingConsent?: boolean;
}

const DAY_MS = 86_400_000;

/** Who may see a client: everyone with "See all clients", else the owner, broker or registrar. */
export function clientScope(actor: CrmActor): Record<string, unknown> {
  const base = { developerId: actor.developerId };
  if (actor.kind === "broker") return { ...base, brokerUserId: actor.userId };
  if (can(actor, "clients_all")) return base;
  return {
    ...base,
    $or: [{ ownerUserId: actor.userId }, { registeredByUserId: actor.userId }],
  };
}

export async function findClientByPhone(
  developerId: string,
  phone: string,
): Promise<ClientRow | null> {
  const normal = normalizeContactPhone(phone);
  if (!normal) return null;
  await connectToDatabase();
  return (await SalesClient.findOne({ developerId, phones: normal }).lean()) as ClientRow | null;
}

/**
 * Finds the client by phone, or creates one. A new client is credited to the
 * person creating it (and their broker) for `creditDays`.
 */
export async function findOrCreateClient(
  actor: CrmActor,
  input: ClientInput,
  creditDays = 90,
): Promise<{ client: ClientRow; created: boolean }> {
  const phone = normalizeNewPhone(input.phone) || normalizeContactPhone(input.phone);
  if (!phone) throw new CrmError("Enter a valid mobile number with its country code", 400);
  const existing = await findClientByPhone(actor.developerId, phone);
  if (existing) return { client: existing, created: false };
  const now = new Date();
  const otherPhones = (input.otherPhones ?? [])
    .map((p) => normalizeContactPhone(p))
    .filter((p) => p && p !== phone);
  const created = (await SalesClient.create({
    developerId: actor.developerId,
    kind: input.kind ?? "person",
    name: input.name,
    phones: [phone, ...new Set(otherPhones)],
    email: input.email ?? "",
    taxPin: input.taxPin ?? "",
    companyRegNo: input.companyRegNo ?? "",
    address: input.address ?? "",
    country: input.country ?? "",
    coBuyers: input.coBuyers ?? [],
    nextOfKin: input.nextOfKin ?? null,
    tags: input.tags ?? [],
    notes: input.notes ?? "",
    marketingConsent: Boolean(input.marketingConsent),
    marketingConsentAt: input.marketingConsent ? now : null,
    ownerUserId: actor.kind === "staff" ? actor.userId : "",
    brokerUserId: actor.kind === "broker" ? actor.userId : "",
    registeredByUserId: actor.userId,
    creditUntil: new Date(now.getTime() + creditDays * DAY_MS),
  })) as { toObject: () => ClientRow };
  return { client: created.toObject(), created: true };
}

/** The client file for a member account who reserved online (marketplace). */
export async function clientForMember(developerId: string, userId: string): Promise<ClientRow> {
  await connectToDatabase();
  const linked = (await SalesClient.findOne({ developerId, userId }).lean()) as ClientRow | null;
  if (linked) return linked;
  const user = (await User.findById(userId).select("name email phone").lean()) as {
    name?: string;
    email?: string;
    phone?: string;
  } | null;
  if (!user) throw new CrmError("Buyer not found", 404);
  const phone = normalizeContactPhone(user.phone ?? "");
  if (phone) {
    const byPhone = (await SalesClient.findOneAndUpdate(
      { developerId, phones: phone, userId: "" },
      { $set: { userId } },
      { new: true },
    ).lean()) as ClientRow | null;
    if (byPhone) return byPhone;
  }
  const created = (await SalesClient.create({
    developerId,
    name: user.name?.trim() || "Buyer",
    phones: phone ? [phone] : [],
    email: user.email ?? "",
    userId,
    registeredByUserId: userId,
  })) as { toObject: () => ClientRow };
  return created.toObject();
}

export async function getClient(actor: CrmActor, id: string): Promise<ClientRow> {
  await connectToDatabase();
  const row = (await SalesClient.findOne({ _id: id, ...clientScope(actor) }).lean()) as
    | ClientRow
    | null;
  if (!row) throw new CrmError("Client not found", 404);
  return row;
}

export async function listClients(
  actor: CrmActor,
  filter: { q?: string; developmentId?: string; limit?: number } = {},
): Promise<ClientRow[]> {
  await connectToDatabase();
  const query: Record<string, unknown> = { ...clientScope(actor) };
  if (filter.q) {
    const safe = filter.q.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const phone = normalizeContactPhone(filter.q);
    const or = [
      { name: { $regex: safe, $options: "i" } },
      { email: { $regex: safe, $options: "i" } },
      ...(phone ? [{ phones: phone }] : []),
    ];
    query.$and = [...((query.$and as unknown[]) ?? []), { $or: or }];
  }
  if (filter.developmentId) {
    const ids = (await Reservation.distinct("clientId", {
      developerId: actor.developerId,
      developmentId: filter.developmentId,
    })) as string[];
    query._id = { $in: ids.filter(Boolean) };
  }
  return (await SalesClient.find(query)
    .sort({ updatedAt: -1 })
    .limit(Math.min(filter.limit ?? 200, 500))
    .lean()) as ClientRow[];
}

export async function updateClient(
  actor: CrmActor,
  id: string,
  input: Partial<ClientInput> & { ownerUserId?: string },
): Promise<void> {
  const row = await getClient(actor, id);
  const set: Record<string, unknown> = {};
  for (const key of [
    "kind",
    "name",
    "email",
    "taxPin",
    "companyRegNo",
    "address",
    "country",
    "coBuyers",
    "nextOfKin",
    "tags",
    "notes",
  ] as const) {
    if (input[key] !== undefined) set[key] = input[key];
  }
  if (input.phone !== undefined || input.otherPhones !== undefined) {
    const main = input.phone
      ? normalizeContactPhone(input.phone)
      : (row.phones[0] ?? "");
    if (!main) throw new CrmError("Enter a valid mobile number with its country code", 400);
    const others = (input.otherPhones ?? row.phones.slice(1))
      .map((p) => normalizeContactPhone(p))
      .filter((p) => p && p !== main);
    const phones = [main, ...new Set(others)];
    const clash = await SalesClient.exists({
      developerId: actor.developerId,
      _id: { $ne: id },
      phones: { $in: phones },
    });
    if (clash) throw new CrmError("Another client already has this phone number.", 409);
    set.phones = phones;
  }
  if (input.marketingConsent !== undefined) {
    set.marketingConsent = input.marketingConsent;
    set.marketingConsentAt = input.marketingConsent ? new Date() : null;
  }
  // Only the developer moves a client to another staff member (credit disputes).
  if (input.ownerUserId !== undefined) {
    if (actor.kind !== "developer") throw new CrmError("Only the developer can do this.", 403);
    set.ownerUserId = input.ownerUserId;
  }
  await SalesClient.updateOne({ _id: id }, { $set: set });
  if (set.ownerUserId !== undefined) {
    await recordAudit({
      actor: { userId: actor.userId, role: "admin" },
      action: "crm.client_reassigned",
      entityType: "sales_client",
      entityId: id,
      before: { ownerUserId: row.ownerUserId ?? "" },
      after: { ownerUserId: set.ownerUserId },
    });
  }
}
