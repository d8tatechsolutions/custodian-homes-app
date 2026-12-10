import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { type CrmActor, CrmError, can, requireCan } from "@/lib/crm/actor";
import {
  type ImportedLead,
  LEAD_SOURCE_LABELS,
  type LeadScore,
  leadScore,
  MANUAL_STAGES,
  needsAlert,
  nextInTurn,
} from "@/lib/crm/lead-rules";
import { settingsOf } from "@/lib/crm/stock";
import { LAUNCH_COUNTRIES } from "@/lib/launch-countries";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { isValidMobile, normalizeStoredPhone } from "@/lib/phone";
import { DeveloperBooks } from "@/models/crm/Money";
import {
  type LeadSource,
  type LeadStage,
  SalesCampaign,
  SalesClient,
  SalesLead,
} from "@/models/crm/Sales";
import { Development, DevelopmentBroker, Reservation } from "@/models/Development";
import { User } from "@/models/User";

/**
 * Leads (CRM phase 2, decision 2026-12-10): captured from the Marketplace, the
 * project's link, campaigns' tracked links, broker links, the office QR code,
 * walk-ins, phone calls and Excel imports. One open lead per project and phone
 * (also a unique index); new leads are shared out to sales agents in turn; a
 * lead nobody contacted raises an alert after the project's alert hours.
 */

export const LEADS_PATH = "/dashboard/admin/crm/leads";
export const STAFF_LEADS_PATH = "/dashboard/caretaker/crm/leads";

/** The lead page for whoever is told: the developer, a broker or a staff member. */
async function leadLink(userId: string, developerId: string, id: string): Promise<string> {
  if (userId === developerId) return `${LEADS_PATH}/${id}`;
  const user = (await User.findById(userId).select("role").lean()) as { role?: string } | null;
  return user?.role === "broker"
    ? `/dashboard/broker/crm/leads/${id}`
    : `${STAFF_LEADS_PATH}/${id}`;
}
const DAY_MS = 86_400_000;
const CONTACT_KINDS = new Set(["call", "sms", "email", "whatsapp", "meeting"]);

export interface LeadRow {
  _id: unknown;
  developerId: string;
  developmentId: string;
  clientId?: string;
  name: string;
  phone: string;
  email?: string;
  source: LeadSource;
  campaignId?: string;
  stage: LeadStage;
  open: boolean;
  lostReason?: string;
  tags?: string[];
  assignedToUserId?: string;
  brokerUserId?: string;
  registeredByUserId?: string;
  creditUntil?: Date | null;
  interest?: { unitType?: string; budget?: number; unitId?: string };
  facts?: { siteVisitAttended?: boolean; budgetConfirmed?: boolean; depositReady?: boolean };
  scoreOverride?: string;
  lastContactAt?: Date | null;
  nextFollowUpAt?: Date | null;
  alertedAt?: Date | null;
  marketingConsent?: boolean;
  notes?: { text: string; byUserId: string; at: Date; kind: string }[];
  createdAt?: Date;
  updatedAt?: Date;
}

/** Who sees which leads: brokers their own; "all leads" everyone's; others theirs. */
export function leadScope(actor: CrmActor): Record<string, unknown> {
  const base = { developerId: actor.developerId };
  if (actor.kind === "broker") return { ...base, brokerUserId: actor.userId };
  if (can(actor, "leads_all")) return base;
  return {
    ...base,
    $or: [{ assignedToUserId: actor.userId }, { registeredByUserId: actor.userId }],
  };
}

/** A phone typed for a lead: a mobile number; local numbers read in the project's country. */
export function leadPhone(value: string, country: string): string {
  const dial = (LAUNCH_COUNTRIES.find((c) => c.code === country) ?? LAUNCH_COUNTRIES[0]).dial;
  const phone = normalizeStoredPhone(value, dial);
  return phone && isValidMobile(phone) ? phone : "";
}

/** The next sales agent in turn who works leads (round-robin), or "" when there is none. */
async function nextAgent(developerId: string): Promise<string> {
  const { salesStaffWith } = await import("@/lib/crm/team");
  const agents = await salesStaffWith(developerId, "leads_work");
  if (agents.length === 0) return "";
  const books = (await DeveloperBooks.findOneAndUpdate(
    { developerId },
    { $setOnInsert: { developerId } },
    { upsert: true, new: true },
  ).lean()) as { lastAssignedUserId?: string } | null;
  const last = books?.lastAssignedUserId ?? "";
  const next = nextInTurn(agents, last);
  // Conditional: two leads at once never both take the same turn.
  const moved = await DeveloperBooks.updateOne(
    { developerId, lastAssignedUserId: last },
    { $set: { lastAssignedUserId: next } },
  );
  if ((moved?.modifiedCount ?? 0) === 0) {
    const fresh = (await DeveloperBooks.findOne({ developerId }).lean()) as {
      lastAssignedUserId?: string;
    } | null;
    const retry = nextInTurn(agents, fresh?.lastAssignedUserId ?? "");
    await DeveloperBooks.updateOne({ developerId }, { $set: { lastAssignedUserId: retry } });
    return retry;
  }
  return next;
}

export interface CaptureInput {
  developerId: string;
  developmentId: string;
  name: string;
  phone: string;
  email?: string;
  source: LeadSource;
  campaignId?: string;
  brokerUserId?: string;
  /** The person who typed it in (staff, broker); "" for the public forms. */
  registeredByUserId?: string;
  /** A staff member taking the lead for themselves (else round-robin). */
  assignTo?: string;
  unitType?: string;
  budget?: number;
  unitId?: string;
  note?: string;
  marketingConsent?: boolean;
  tags?: string[];
}

/**
 * Adds a lead, or notes the new enquiry on the open lead with the same phone in
 * the project (duplicates by phone). Returns the lead and whether it was new.
 */
export async function captureLead(
  input: CaptureInput,
): Promise<{ id: string; created: boolean; assignedToUserId: string }> {
  await connectToDatabase();
  const project = (await Development.findOne({
    _id: input.developmentId,
    developerId: input.developerId,
  })
    .select("name country sales")
    .lean()) as { name: string; country?: string; sales?: Record<string, unknown> } | null;
  if (!project) throw new CrmError("Project not found", 404);
  const phone = leadPhone(input.phone, project.country ?? "KE");
  if (!phone) throw new CrmError("Enter a valid mobile number with its country code", 400);
  const now = new Date();
  const source = LEAD_SOURCE_LABELS[input.source];

  const existing = (await SalesLead.findOne({
    developmentId: input.developmentId,
    phone,
    open: true,
  }).lean()) as LeadRow | null;
  if (existing) {
    await SalesLead.updateOne(
      { _id: existing._id },
      {
        $push: {
          notes: {
            text: `Asked again (${source})${input.note ? `: ${input.note}` : ""}`,
            byUserId: input.registeredByUserId || "system",
            at: now,
            kind: "system",
          },
        },
        ...(input.marketingConsent ? { $set: { marketingConsent: true } } : {}),
      },
    );
    return {
      id: String(existing._id),
      created: false,
      assignedToUserId: existing.assignedToUserId ?? "",
    };
  }

  const client = (await SalesClient.findOne({ developerId: input.developerId, phones: phone })
    .select("_id ownerUserId brokerUserId creditUntil")
    .lean()) as {
    _id: unknown;
    ownerUserId?: string;
    brokerUserId?: string;
    creditUntil?: Date | null;
  } | null;
  // A client still in someone's credit stays with that agent (lead credit rule).
  const creditHolder =
    client?.ownerUserId && client.creditUntil && new Date(client.creditUntil) > now
      ? client.ownerUserId
      : "";
  const assignedToUserId = input.assignTo || creditHolder || (await nextAgent(input.developerId));
  const creditDays = settingsOf(project as { sales?: Record<string, never> }).leadCreditDays;
  let created: { _id: unknown };
  try {
    created = (await SalesLead.create({
      developerId: input.developerId,
      developmentId: input.developmentId,
      clientId: client ? String(client._id) : "",
      name: input.name,
      phone,
      email: input.email ?? "",
      source: input.source,
      campaignId: input.campaignId ?? "",
      assignedToUserId,
      brokerUserId: input.brokerUserId ?? client?.brokerUserId ?? "",
      registeredByUserId: input.registeredByUserId ?? "",
      creditUntil: input.registeredByUserId ? new Date(now.getTime() + creditDays * DAY_MS) : null,
      interest: {
        unitType: input.unitType ?? "",
        budget: input.budget ?? 0,
        unitId: input.unitId ?? "",
      },
      marketingConsent: Boolean(input.marketingConsent),
      tags: input.tags ?? [],
      notes: input.note
        ? [
            {
              text: input.note,
              byUserId: input.registeredByUserId || "system",
              at: now,
              kind: "note",
            },
          ]
        : [],
    })) as { _id: unknown };
  } catch (error) {
    // The same phone arrived twice at once: the other request made the lead.
    if (error && typeof error === "object" && (error as { code?: number }).code === 11000) {
      const other = (await SalesLead.findOne({
        developmentId: input.developmentId,
        phone,
        open: true,
      }).lean()) as LeadRow | null;
      if (other) {
        return {
          id: String(other._id),
          created: false,
          assignedToUserId: other.assignedToUserId ?? "",
        };
      }
    }
    throw error;
  }
  const id = String(created._id);
  if (assignedToUserId && assignedToUserId !== input.registeredByUserId) {
    const name = input.name;
    await notifyUser(assignedToUserId, {
      type: "crm:lead",
      title: "New lead",
      body: `${name} is interested in ${project.name} (${source}).`,
      localize: (t) => ({
        title: t("New lead"),
        body: t("{name} is interested in {project} ({source}).", {
          name,
          project: project.name,
          source: t(source),
        }),
      }),
      data: { eventId: `${id}:assigned:${assignedToUserId}`, leadId: id },
      link: await leadLink(assignedToUserId, input.developerId, id),
      channels: ["in-app"],
    });
  }
  return { id, created: true, assignedToUserId };
}

/** Staff or a broker types in a lead (walk-in, phone call, referral…). */
export async function addLead(
  actor: CrmActor,
  input: Omit<CaptureInput, "developerId" | "registeredByUserId" | "brokerUserId">,
): Promise<{ id: string; created: boolean }> {
  requireCan(actor, "leads_add");
  if (actor.kind === "broker" && !actor.developmentIds.includes(input.developmentId)) {
    throw new CrmError("Project not found", 404);
  }
  if (input.assignTo && input.assignTo !== actor.userId && !can(actor, "leads_all")) {
    throw new CrmError("You can only take leads for yourself.", 403);
  }
  const result = await captureLead({
    ...input,
    developerId: actor.developerId,
    registeredByUserId: actor.userId,
    brokerUserId: actor.kind === "broker" ? actor.userId : "",
    assignTo:
      input.assignTo ?? (actor.kind === "staff" && can(actor, "leads_work") ? actor.userId : ""),
  });
  return { id: result.id, created: result.created };
}

// ------------------------------------------------------------------ reading

export interface LeadListItem {
  id: string;
  developmentId: string;
  projectName: string;
  name: string;
  phone: string;
  email: string;
  source: LeadSource;
  campaignName: string;
  stage: LeadStage;
  score: LeadScore;
  scoreOverridden: boolean;
  tags: string[];
  assignedToUserId: string;
  assignedToName: string;
  brokerName: string;
  lastContactAt: string | null;
  nextFollowUpAt: string | null;
  createdAt: string;
  /** "Also in <project> · <stage> · <agent>" (decision: everyone, limited). */
  alsoIn: { projectName: string; stage: string; agentName: string }[];
  clientId: string;
}

async function userNames(ids: string[]): Promise<Map<string, string>> {
  const clean = [...new Set(ids.filter((id) => Types.ObjectId.isValid(id)))];
  if (clean.length === 0) return new Map();
  const rows = (await User.find({ _id: { $in: clean } })
    .select("name")
    .lean()) as { _id: unknown; name?: string }[];
  return new Map(rows.map((r) => [String(r._id), r.name?.trim() ?? ""]));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function listLeads(
  actor: CrmActor,
  filter: {
    developmentId?: string;
    stage?: LeadStage | "open";
    score?: LeadScore;
    q?: string;
    assignedTo?: string;
    campaignId?: string;
    tag?: string;
  } = {},
): Promise<LeadListItem[]> {
  await connectToDatabase();
  const query: Record<string, unknown> = { ...leadScope(actor) };
  if (filter.developmentId) query.developmentId = filter.developmentId;
  if (actor.kind === "broker") {
    query.developmentId = filter.developmentId
      ? actor.developmentIds.includes(filter.developmentId)
        ? filter.developmentId
        : "none"
      : { $in: actor.developmentIds };
  }
  if (filter.stage === "open") query.open = true;
  else if (filter.stage) query.stage = filter.stage;
  if (filter.assignedTo) query.assignedToUserId = filter.assignedTo;
  if (filter.campaignId) query.campaignId = filter.campaignId;
  if (filter.tag) query.tags = filter.tag;
  if (filter.q) {
    const text = new RegExp(escapeRegex(filter.q.slice(0, 100)), "i");
    const scope = query.$or;
    delete query.$or;
    query.$and = [
      ...(scope ? [{ $or: scope }] : []),
      { $or: [{ name: text }, { phone: text }, { email: text }] },
    ];
  }
  const rows = (await SalesLead.find(query)
    .select("-notes")
    .sort({ open: -1, updatedAt: -1 })
    .limit(500)
    .lean()) as LeadRow[];
  const now = new Date();

  // Cross-project badge: the same phone's open leads in the developer's other projects.
  const phones = [...new Set(rows.map((r) => r.phone))];
  const others = phones.length
    ? ((await SalesLead.find({
        developerId: actor.developerId,
        phone: { $in: phones },
      })
        .select("phone developmentId stage assignedToUserId")
        .lean()) as LeadRow[])
    : [];
  const projectIds = [
    ...new Set([...rows.map((r) => r.developmentId), ...others.map((o) => o.developmentId)]),
  ];
  const projects = (await Development.find({ _id: { $in: projectIds } })
    .select("name")
    .lean()) as { _id: unknown; name: string }[];
  const projectName = new Map(projects.map((p) => [String(p._id), p.name]));
  const campaignIds = [...new Set(rows.map((r) => r.campaignId).filter(Boolean))] as string[];
  const campaigns = campaignIds.length
    ? ((await SalesCampaign.find({ _id: { $in: campaignIds } })
        .select("name")
        .lean()) as { _id: unknown; name: string }[])
    : [];
  const campaignName = new Map(campaigns.map((c) => [String(c._id), c.name]));
  const names = await userNames([
    ...rows.map((r) => r.assignedToUserId ?? ""),
    ...rows.map((r) => r.brokerUserId ?? ""),
    ...others.map((o) => o.assignedToUserId ?? ""),
  ]);

  return rows.map((r) => {
    const { score, overridden } = leadScore(r, now);
    return {
      id: String(r._id),
      developmentId: r.developmentId,
      projectName: projectName.get(r.developmentId) ?? "",
      name: r.name,
      phone: r.phone,
      email: r.email ?? "",
      source: r.source,
      campaignName: campaignName.get(r.campaignId ?? "") ?? "",
      stage: r.stage,
      score,
      scoreOverridden: overridden,
      tags: r.tags ?? [],
      assignedToUserId: r.assignedToUserId ?? "",
      assignedToName: names.get(r.assignedToUserId ?? "") ?? "",
      brokerName: names.get(r.brokerUserId ?? "") ?? "",
      lastContactAt: r.lastContactAt ? new Date(r.lastContactAt).toISOString() : null,
      nextFollowUpAt: r.nextFollowUpAt ? new Date(r.nextFollowUpAt).toISOString() : null,
      createdAt: new Date(r.createdAt ?? now).toISOString(),
      alsoIn: others
        .filter((o) => o.phone === r.phone && o.developmentId !== r.developmentId)
        .map((o) => ({
          projectName: projectName.get(o.developmentId) ?? "",
          stage: o.stage,
          agentName: names.get(o.assignedToUserId ?? "") ?? "",
        })),
      clientId: r.clientId ?? "",
    };
  });
}

export async function loadLead(actor: CrmActor, id: string): Promise<LeadRow> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new CrmError("Lead not found", 404);
  const row = (await SalesLead.findOne({ ...leadScope(actor), _id: id }).lean()) as LeadRow | null;
  if (!row) throw new CrmError("Lead not found", 404);
  return row;
}

export interface LeadDetail extends LeadListItem {
  facts: { siteVisitAttended: boolean; budgetConfirmed: boolean; depositReady: boolean };
  interest: { unitType: string; budget: number; unitId: string };
  automaticScore: LeadScore;
  scoreOverride: string;
  lostReason: string;
  marketingConsent: boolean;
  creditUntil: string | null;
  registeredByName: string;
  notes: { text: string; byName: string; at: string; kind: string }[];
  /** Notes from the developer's other projects: only for the developer and finance. */
  otherNotes: { projectName: string; text: string; at: string }[];
}

export async function getLead(actor: CrmActor, id: string): Promise<LeadDetail> {
  const row = await loadLead(actor, id);
  const [item] = await listLeads(actor, { q: row.phone, developmentId: row.developmentId });
  const base =
    item && item.id === id ? item : (await listLeads(actor, {})).find((l) => l.id === id);
  if (!base) throw new CrmError("Lead not found", 404);
  const now = new Date();
  const { automatic } = leadScore(row, now);
  const names = await userNames([
    row.registeredByUserId ?? "",
    ...(row.notes ?? []).map((n) => n.byUserId),
  ]);
  let otherNotes: LeadDetail["otherNotes"] = [];
  if (
    actor.kind !== "broker" &&
    (actor.kind === "developer" || actor.permissions.includes("money_view"))
  ) {
    const others = (await SalesLead.find({
      developerId: actor.developerId,
      phone: row.phone,
      _id: { $ne: row._id },
    })
      .select("developmentId notes")
      .lean()) as LeadRow[];
    const projects = (await Development.find({ _id: { $in: others.map((o) => o.developmentId) } })
      .select("name")
      .lean()) as { _id: unknown; name: string }[];
    const pName = new Map(projects.map((p) => [String(p._id), p.name]));
    otherNotes = others.flatMap((o) =>
      (o.notes ?? []).map((n) => ({
        projectName: pName.get(o.developmentId) ?? "",
        text: n.text,
        at: new Date(n.at).toISOString(),
      })),
    );
  }
  return {
    ...base,
    facts: {
      siteVisitAttended: Boolean(row.facts?.siteVisitAttended),
      budgetConfirmed: Boolean(row.facts?.budgetConfirmed),
      depositReady: Boolean(row.facts?.depositReady),
    },
    interest: {
      unitType: row.interest?.unitType ?? "",
      budget: row.interest?.budget ?? 0,
      unitId: row.interest?.unitId ?? "",
    },
    automaticScore: automatic,
    scoreOverride: row.scoreOverride ?? "",
    lostReason: row.lostReason ?? "",
    marketingConsent: Boolean(row.marketingConsent),
    creditUntil: row.creditUntil ? new Date(row.creditUntil).toISOString() : null,
    registeredByName: names.get(row.registeredByUserId ?? "") ?? "",
    notes: [...(row.notes ?? [])]
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .map((n) => ({
        text: n.text,
        byName: n.byUserId === "system" ? "" : (names.get(n.byUserId) ?? ""),
        at: new Date(n.at).toISOString(),
        kind: n.kind,
      })),
    otherNotes,
  };
}

// ------------------------------------------------------------------ working a lead

export interface LeadUpdate {
  stage?: LeadStage;
  lostReason?: string;
  tags?: string[];
  facts?: { siteVisitAttended?: boolean; budgetConfirmed?: boolean; depositReady?: boolean };
  scoreOverride?: "" | LeadScore;
  nextFollowUpAt?: Date | null;
  interest?: { unitType?: string; budget?: number; unitId?: string };
  assignedToUserId?: string;
  name?: string;
  email?: string;
  marketingConsent?: boolean;
}

export async function updateLead(actor: CrmActor, id: string, input: LeadUpdate): Promise<void> {
  requireCan(actor, "leads_work");
  const row = await loadLead(actor, id);
  const set: Record<string, unknown> = {};
  const notes: { text: string; byUserId: string; at: Date; kind: string }[] = [];
  const now = new Date();
  if (input.stage && input.stage !== row.stage) {
    if (!MANUAL_STAGES.includes(input.stage)) {
      throw new CrmError("Booked and Won follow the booking itself.", 400);
    }
    if (!row.open && row.stage === "won") throw new CrmError("This lead is already won.", 409);
    if (input.stage === "lost" && !input.lostReason?.trim()) {
      throw new CrmError("Say why the lead was lost", 400);
    }
    set.stage = input.stage;
    set.open = input.stage !== "lost";
    if (input.stage === "lost") set.lostReason = input.lostReason;
    notes.push({ text: `Stage: ${input.stage}`, byUserId: actor.userId, at: now, kind: "system" });
  }
  if (input.tags)
    set.tags = [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 20);
  if (input.facts) {
    for (const [key, value] of Object.entries(input.facts)) {
      if (typeof value === "boolean") set[`facts.${key}`] = value;
    }
  }
  if (input.scoreOverride !== undefined) set.scoreOverride = input.scoreOverride;
  if (input.nextFollowUpAt !== undefined) set.nextFollowUpAt = input.nextFollowUpAt;
  if (input.interest) {
    for (const [key, value] of Object.entries(input.interest)) {
      if (value !== undefined) set[`interest.${key}`] = value;
    }
  }
  if (input.name) set.name = input.name;
  if (input.email !== undefined) set.email = input.email;
  if (input.marketingConsent !== undefined) set.marketingConsent = input.marketingConsent;
  if (input.assignedToUserId !== undefined && input.assignedToUserId !== row.assignedToUserId) {
    if (!can(actor, "leads_all")) throw new CrmError("Only the developer can reassign leads.", 403);
    if (input.assignedToUserId) {
      const { salesStaffWith } = await import("@/lib/crm/team");
      const agents = await salesStaffWith(actor.developerId, "leads_work");
      if (!agents.includes(input.assignedToUserId)) {
        throw new CrmError("Choose a sales agent from your team.", 400);
      }
    }
    set.assignedToUserId = input.assignedToUserId;
    notes.push({ text: "Reassigned", byUserId: actor.userId, at: now, kind: "system" });
  }
  if (Object.keys(set).length === 0) return;
  // A lead reopened from Lost must not clash with another open lead for the phone.
  try {
    await SalesLead.updateOne(
      { _id: row._id },
      { $set: set, ...(notes.length ? { $push: { notes: { $each: notes } } } : {}) },
    );
  } catch (error) {
    if (error && typeof error === "object" && (error as { code?: number }).code === 11000) {
      throw new CrmError("This phone already has an open lead in this project.", 409);
    }
    throw error;
  }
  if (set.assignedToUserId) {
    const assignee = String(set.assignedToUserId);
    await notifyUser(assignee, {
      type: "crm:lead",
      title: "Lead assigned to you",
      body: row.name,
      localize: (t) => ({ title: t("Lead assigned to you"), body: row.name }),
      data: { eventId: `${id}:assigned:${assignee}:${now.getTime()}`, leadId: id },
      link: await leadLink(assignee, actor.developerId, id),
      channels: ["in-app"],
    });
  }
  if (set.assignedToUserId !== undefined || set.stage === "lost") {
    await recordAudit({
      actor: { userId: actor.userId, role: actor.kind },
      action: "crm.lead_updated",
      entityType: "sales_lead",
      entityId: id,
      before: { stage: row.stage, assignedToUserId: row.assignedToUserId ?? "" },
      after: set,
    });
  }
}

/** A note or a contact (call, SMS, email, WhatsApp, meeting) on the lead's timeline. */
export async function addLeadNote(
  actor: CrmActor,
  id: string,
  input: { text: string; kind: "note" | "call" | "sms" | "email" | "whatsapp" | "meeting" },
): Promise<void> {
  requireCan(actor, "leads_work");
  const row = await loadLead(actor, id);
  const now = new Date();
  const contact = CONTACT_KINDS.has(input.kind);
  await SalesLead.updateOne(
    { _id: row._id },
    {
      $push: { notes: { text: input.text, byUserId: actor.userId, at: now, kind: input.kind } },
      ...(contact
        ? {
            $set: {
              lastContactAt: now,
              ...(row.stage === "new" ? { stage: "contacted" } : {}),
            },
          }
        : {}),
    },
  );
}

/** Makes the client file from a lead (or finds it by phone) and links them. */
export async function leadToClient(actor: CrmActor, id: string): Promise<{ clientId: string }> {
  requireCan(actor, "leads_work");
  const row = await loadLead(actor, id);
  if (row.clientId) return { clientId: row.clientId };
  const { findOrCreateClient } = await import("@/lib/crm/clients");
  const { client } = await findOrCreateClient(actor, {
    name: row.name,
    phone: row.phone,
    email: row.email,
    marketingConsent: row.marketingConsent,
  });
  const clientId = String(client._id);
  await SalesLead.updateMany(
    { developerId: actor.developerId, phone: row.phone, clientId: "" },
    { $set: { clientId } },
  );
  // The broker who brought the lead keeps the client's credit.
  if (row.brokerUserId && !client.brokerUserId) {
    await SalesClient.updateOne(
      { _id: clientId, brokerUserId: "" },
      { $set: { brokerUserId: row.brokerUserId } },
    );
  }
  return { clientId };
}

// ------------------------------------------------------------------ booking events

async function leadsOfBooking(reservationId: string): Promise<{
  developmentId: string;
  phones: string[];
} | null> {
  await connectToDatabase();
  const booking = (await Reservation.findById(reservationId)
    .select("developmentId clientId")
    .lean()) as { developmentId: string; clientId?: string } | null;
  if (!booking?.clientId || !Types.ObjectId.isValid(booking.clientId)) return null;
  const client = (await SalesClient.findById(booking.clientId).select("phones").lean()) as {
    phones?: string[];
  } | null;
  if (!client?.phones?.length) return null;
  return { developmentId: booking.developmentId, phones: client.phones };
}

export async function leadBooked(reservationId: string): Promise<void> {
  const found = await leadsOfBooking(reservationId);
  if (!found) return;
  await SalesLead.updateMany(
    { developmentId: found.developmentId, phone: { $in: found.phones }, open: true },
    {
      $set: { stage: "booked" },
      $push: { notes: { text: "Booked", byUserId: "system", at: new Date(), kind: "system" } },
    },
  );
}

export async function leadWon(reservationId: string): Promise<void> {
  const found = await leadsOfBooking(reservationId);
  if (!found) return;
  await SalesLead.updateMany(
    { developmentId: found.developmentId, phone: { $in: found.phones }, open: true },
    {
      $set: { stage: "won", open: false },
      $push: {
        notes: {
          text: "Sale agreement signed",
          byUserId: "system",
          at: new Date(),
          kind: "system",
        },
      },
    },
  );
}

/** A cancelled booking puts the lead back to Negotiating. */
export async function leadReopened(reservationId: string): Promise<void> {
  const found = await leadsOfBooking(reservationId);
  if (!found) return;
  await SalesLead.updateMany(
    {
      developmentId: found.developmentId,
      phone: { $in: found.phones },
      open: true,
      stage: "booked",
    },
    {
      $set: { stage: "negotiating" },
      $push: {
        notes: { text: "Booking cancelled", byUserId: "system", at: new Date(), kind: "system" },
      },
    },
  );
}

// ------------------------------------------------------------------ the daily alert

/** Daily: leads nobody contacted within the project's alert hours alert the agent and developer. */
export async function runLeadAlerts(now: Date): Promise<{ alerted: number }> {
  await connectToDatabase();
  const candidates = (await SalesLead.find({
    stage: "new",
    open: true,
    lastContactAt: null,
    alertedAt: null,
    createdAt: { $lte: new Date(now.getTime() - 3_600_000) },
  })
    .select(
      "developerId developmentId name assignedToUserId stage lastContactAt alertedAt createdAt",
    )
    .limit(2000)
    .lean()) as LeadRow[];
  const projectIds = [...new Set(candidates.map((c) => c.developmentId))];
  const projects = (await Development.find({ _id: { $in: projectIds } })
    .select("name sales")
    .lean()) as { _id: unknown; name: string; sales?: Record<string, never> }[];
  const byId = new Map(projects.map((p) => [String(p._id), p]));
  let alerted = 0;
  for (const lead of candidates) {
    const project = byId.get(lead.developmentId);
    if (!project) continue;
    const hours = settingsOf(project).leadAlertHours;
    if (!needsAlert(lead, hours, now)) continue;
    const claimed = await SalesLead.updateOne(
      { _id: lead._id, alertedAt: null },
      { $set: { alertedAt: now } },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) continue;
    alerted += 1;
    const id = String(lead._id);
    const recipients = new Set([lead.developerId, lead.assignedToUserId ?? ""].filter(Boolean));
    for (const userId of recipients) {
      await notifyUser(userId, {
        type: "crm:lead",
        title: "Lead waiting for contact",
        body: `${lead.name} (${project.name}) has not been contacted in ${hours} hours.`,
        localize: (t) => ({
          title: t("Lead waiting for contact"),
          body: t("{name} ({project}) has not been contacted in {hours} hours.", {
            name: lead.name,
            project: project.name,
            hours: String(hours),
          }),
        }),
        data: { eventId: `${id}:uncontacted`, leadId: id },
        link: await leadLink(userId, lead.developerId, id),
        channels: ["in-app", "email"],
      });
    }
  }
  return { alerted };
}

// ------------------------------------------------------------------ import

/** Leads from an Excel sheet (already read into rows): added, duplicates noted, bad rows counted. */
export async function importLeads(
  actor: CrmActor,
  input: { developmentId: string; leads: ImportedLead[]; campaignId?: string },
): Promise<{ added: number; duplicates: number; invalid: number }> {
  requireCan(actor, "leads_add");
  if (input.leads.length > 2000) throw new CrmError("Import at most 2,000 rows at a time", 400);
  let added = 0;
  let duplicates = 0;
  let invalid = 0;
  for (const lead of input.leads) {
    try {
      const result = await captureLead({
        developerId: actor.developerId,
        developmentId: input.developmentId,
        name: lead.name,
        phone: lead.phone,
        email: lead.email,
        source: "import",
        campaignId: input.campaignId,
        registeredByUserId: actor.userId,
        brokerUserId: actor.kind === "broker" ? actor.userId : "",
        unitType: lead.unitType,
        budget: lead.budget,
        note: lead.notes,
      });
      if (result.created) added += 1;
      else duplicates += 1;
    } catch (error) {
      if (error instanceof CrmError && error.status === 400) invalid += 1;
      else throw error;
    }
  }
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.leads_imported",
    entityType: "development",
    entityId: input.developmentId,
    after: { added, duplicates, invalid },
  });
  return { added, duplicates, invalid };
}

// ------------------------------------------------------------------ public capture

/**
 * The public forms: the project link (/p/<code>), a campaign's tracked link,
 * a broker's link and the office QR code. The code says which one.
 */
export async function resolveLeadCode(code: string): Promise<{
  developerId: string;
  developmentId: string;
  campaignId: string;
  source: LeadSource;
} | null> {
  await connectToDatabase();
  const clean = code.trim().slice(0, 24);
  if (!/^[a-zA-Z0-9_-]+$/.test(clean)) return null;
  const campaign = (await SalesCampaign.findOne({ code: clean, status: "active" })
    .select("developerId developmentId")
    .lean()) as { _id: unknown; developerId: string; developmentId?: string } | null;
  if (campaign?.developmentId) {
    return {
      developerId: campaign.developerId,
      developmentId: campaign.developmentId,
      campaignId: String(campaign._id),
      source: "project_link",
    };
  }
  // The project's own link: /p/<project id>.
  if (Types.ObjectId.isValid(clean)) {
    const project = (await Development.findOne({
      _id: clean,
      status: { $in: ["selling", "completed"] },
    })
      .select("developerId")
      .lean()) as { developerId: string } | null;
    if (project) {
      return {
        developerId: project.developerId,
        developmentId: clean,
        campaignId: "",
        source: "project_link",
      };
    }
  }
  return null;
}

/** A broker's link is valid only while the broker sells the project. */
export async function brokerOnProject(
  developmentId: string,
  brokerUserId: string,
): Promise<boolean> {
  if (!Types.ObjectId.isValid(brokerUserId)) return false;
  await connectToDatabase();
  return Boolean(await DevelopmentBroker.exists({ developmentId, brokerUserId, status: "active" }));
}
