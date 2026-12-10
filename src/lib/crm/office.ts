import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { type CrmActor, CrmError, can, requireCan } from "@/lib/crm/actor";
import { captureLead, leadPhone } from "@/lib/crm/leads";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { sendSms, smsText } from "@/lib/sms";
import { DeveloperBooks } from "@/models/crm/Money";
import { LobbyVisit, SalesMeeting, SalesTask } from "@/models/crm/Office";
import { SalesLead } from "@/models/crm/Sales";
import { Development } from "@/models/Development";
import { User } from "@/models/User";

/**
 * The sales office (CRM phase 5, decision 2026-12-10): meetings and site
 * visits (pick-up place and time, the site's map pin sent to buyers, group
 * trips, attended / no-show, a follow-up task for the next morning), the front
 * desk lobby (desk check-in or the office QR code) and sales tasks.
 */

export const OFFICE_PATH = "/dashboard/admin/sales/office";
export const STAFF_OFFICE_PATH = "/dashboard/caretaker/sales/office";
const DAY_MS = 86_400_000;

async function names(ids: string[]): Promise<Map<string, string>> {
  const clean = [...new Set(ids.filter((id) => Types.ObjectId.isValid(id)))];
  if (clean.length === 0) return new Map();
  const rows = (await User.find({ _id: { $in: clean } })
    .select("name")
    .lean()) as { _id: unknown; name?: string }[];
  return new Map(rows.map((r) => [String(r._id), r.name ?? ""]));
}

async function checkHost(developerId: string, hostUserId: string): Promise<void> {
  if (hostUserId === developerId) return;
  const { listSalesTeam } = await import("@/lib/crm/team");
  const team = await listSalesTeam(developerId);
  if (!team.some((m) => m.id === hostUserId && m.title !== "caretaker" && m.title !== "agent")) {
    throw new CrmError("Choose someone from your sales team.", 400);
  }
}

/** "Mon 15 Dec, 10:30" in Nairobi time, for texts. */
function eatTime(date: Date): string {
  return new Intl.DateTimeFormat("en-KE", {
    timeZone: "Africa/Nairobi",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

// ------------------------------------------------------------------ meetings and site visits

export interface MeetingInput {
  kind: "meeting" | "site_visit";
  developmentId?: string;
  title?: string;
  startsAt: Date;
  endsAt?: Date | null;
  place?: string;
  pickup?: { place: string; at: Date | null };
  hostUserId?: string;
  /** Leads on this trip or at this meeting (several leads share one site visit). */
  leadIds?: string[];
  /** Text the buyers the pick-up and the site's map pin (SMS, when switched on). */
  sendDirections?: boolean;
}

export async function createMeeting(actor: CrmActor, input: MeetingInput): Promise<{ id: string }> {
  requireCan(actor, "meetings_manage");
  await connectToDatabase();
  const hostUserId = input.hostUserId ?? actor.userId;
  await checkHost(actor.developerId, hostUserId);
  type SiteProject = {
    name: string;
    sitePin?: { latitude?: number | null; longitude?: number | null; directions?: string };
  };
  let project = null as SiteProject | null;
  if (input.developmentId) {
    project = (await Development.findOne({
      _id: input.developmentId,
      developerId: actor.developerId,
    })
      .select("name sitePin")
      .lean()) as SiteProject | null;
    if (!project) throw new CrmError("Project not found", 404);
  }
  if (input.kind === "site_visit" && !input.developmentId) {
    throw new CrmError("Choose the project to visit", 400);
  }
  const leadIds = (input.leadIds ?? []).filter((id) => Types.ObjectId.isValid(id)).slice(0, 50);
  const leads = leadIds.length
    ? ((await SalesLead.find({ _id: { $in: leadIds }, developerId: actor.developerId })
        .select("name phone clientId")
        .lean()) as { _id: unknown; name: string; phone: string; clientId?: string }[])
    : [];
  const created = (await SalesMeeting.create({
    developerId: actor.developerId,
    developmentId: input.developmentId ?? "",
    kind: input.kind,
    title: input.title ?? "",
    startsAt: input.startsAt,
    endsAt: input.endsAt ?? null,
    place: input.place ?? "",
    pickup: input.pickup ?? { place: "", at: null },
    attendees: leads.map((l) => ({
      leadId: String(l._id),
      clientId: l.clientId ?? "",
      name: l.name,
      phone: l.phone,
    })),
    hostUserId,
    createdByUserId: actor.userId,
  })) as { _id: unknown };
  const id = String(created._id);
  if (input.kind === "site_visit" && leads.length > 0) {
    await SalesLead.updateMany(
      { _id: { $in: leads.map((l) => l._id) }, open: true, stage: { $in: ["new", "contacted"] } },
      { $set: { stage: "site_visit" } },
    );
  }
  if (hostUserId !== actor.userId) {
    const when = eatTime(input.startsAt);
    await notifyUser(hostUserId, {
      type: "crm:meeting",
      title: input.kind === "site_visit" ? "Site visit planned" : "Meeting planned",
      body: `${input.title || project?.name || ""} · ${when}`,
      localize: (t) => ({
        title: t(input.kind === "site_visit" ? "Site visit planned" : "Meeting planned"),
        body: `${input.title || project?.name || ""} · ${when}`,
      }),
      data: { eventId: `${id}:host:${hostUserId}`, meetingId: id },
      link: STAFF_OFFICE_PATH,
      channels: ["in-app", "email"],
    });
  }
  if (input.sendDirections && input.kind === "site_visit" && project) {
    const pin =
      project.sitePin?.latitude != null && project.sitePin?.longitude != null
        ? `https://maps.google.com/?q=${project.sitePin.latitude},${project.sitePin.longitude}`
        : "";
    const pickup = input.pickup?.place
      ? `Pick-up: ${input.pickup.place}${input.pickup.at ? `, ${eatTime(input.pickup.at)}` : ""}. `
      : "";
    for (const lead of leads) {
      await sendSms(
        lead.phone,
        smsText(
          `Site visit ${project.name}`,
          `${eatTime(input.startsAt)}. ${pickup}${pin || project.sitePin?.directions || ""}`,
        ),
      );
    }
  }
  return { id };
}

export interface MeetingView {
  id: string;
  kind: "meeting" | "site_visit";
  developmentId: string;
  projectName: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  place: string;
  pickup: { place: string; at: string | null };
  hostUserId: string;
  hostName: string;
  status: "planned" | "done" | "cancelled";
  outcome: string;
  nextStep: string;
  attendees: {
    leadId: string;
    clientId: string;
    name: string;
    phone: string;
    attendance: "expected" | "attended" | "no_show";
  }[];
}

/** The office calendar: everyone with meetings access sees all; others their own. */
export async function listMeetings(
  actor: CrmActor,
  range: { from: Date; to: Date },
): Promise<MeetingView[]> {
  await connectToDatabase();
  const query: Record<string, unknown> = {
    developerId: actor.developerId,
    startsAt: { $gte: range.from, $lte: range.to },
  };
  if (!can(actor, "meetings_manage")) query.hostUserId = actor.userId;
  const rows = (await SalesMeeting.find(query).sort({ startsAt: 1 }).limit(500).lean()) as {
    _id: unknown;
    kind: "meeting" | "site_visit";
    developmentId?: string;
    title?: string;
    startsAt: Date;
    endsAt?: Date | null;
    place?: string;
    pickup?: { place?: string; at?: Date | null };
    hostUserId: string;
    status: "planned" | "done" | "cancelled";
    outcome?: string;
    nextStep?: string;
    attendees: MeetingView["attendees"];
  }[];
  const hostNames = await names(rows.map((r) => r.hostUserId));
  const projects = (await Development.find({
    _id: { $in: rows.map((r) => r.developmentId).filter(Boolean) },
  })
    .select("name")
    .lean()) as { _id: unknown; name: string }[];
  const projectName = new Map(projects.map((p) => [String(p._id), p.name]));
  return rows.map((r) => ({
    id: String(r._id),
    kind: r.kind,
    developmentId: r.developmentId ?? "",
    projectName: projectName.get(r.developmentId ?? "") ?? "",
    title: r.title ?? "",
    startsAt: new Date(r.startsAt).toISOString(),
    endsAt: r.endsAt ? new Date(r.endsAt).toISOString() : null,
    place: r.place ?? "",
    pickup: {
      place: r.pickup?.place ?? "",
      at: r.pickup?.at ? new Date(r.pickup.at).toISOString() : null,
    },
    hostUserId: r.hostUserId,
    hostName: hostNames.get(r.hostUserId) ?? "",
    status: r.status,
    outcome: r.outcome ?? "",
    nextStep: r.nextStep ?? "",
    attendees: r.attendees.map((a) => ({
      leadId: a.leadId ?? "",
      clientId: a.clientId ?? "",
      name: a.name,
      phone: a.phone ?? "",
      attendance: a.attendance,
    })),
  }));
}

/**
 * Closes a meeting or site visit: who came (attended / no-show), the outcome and
 * next step. A site visit makes a follow-up task for the host the next morning.
 */
export async function closeMeeting(
  actor: CrmActor,
  id: string,
  input: {
    status: "done" | "cancelled";
    outcome?: string;
    nextStep?: string;
    attendance?: { leadId: string; attendance: "attended" | "no_show" }[];
  },
): Promise<void> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new CrmError("Meeting not found", 404);
  const row = (await SalesMeeting.findOne({ _id: id, developerId: actor.developerId }).lean()) as {
    _id: unknown;
    kind: string;
    developmentId?: string;
    hostUserId: string;
    status: string;
    startsAt: Date;
    attendees: { leadId: string; name: string; attendance: string }[];
  } | null;
  if (!row) throw new CrmError("Meeting not found", 404);
  if (row.hostUserId !== actor.userId && !can(actor, "meetings_manage")) {
    throw new CrmError("Meeting not found", 404);
  }
  if (row.status !== "planned") throw new CrmError("This meeting is already closed.", 409);
  const attendance = new Map((input.attendance ?? []).map((a) => [a.leadId, a.attendance]));
  const attendees = row.attendees.map((a) => ({
    ...a,
    attendance: attendance.get(a.leadId) ?? a.attendance,
  }));
  await SalesMeeting.updateOne(
    { _id: row._id, status: "planned" },
    {
      $set: {
        status: input.status,
        outcome: input.outcome ?? "",
        nextStep: input.nextStep ?? "",
        attendees,
      },
    },
  );
  if (input.status !== "done") return;
  const came = attendees.filter((a) => a.attendance === "attended").map((a) => a.leadId);
  const now = new Date();
  if (row.kind === "site_visit" && came.length > 0) {
    await SalesLead.updateMany(
      {
        _id: { $in: came.filter((x) => Types.ObjectId.isValid(x)) },
        developerId: actor.developerId,
      },
      {
        $set: { "facts.siteVisitAttended": true, lastContactAt: now },
        $push: {
          notes: {
            text: "Attended the site visit",
            byUserId: actor.userId,
            at: now,
            kind: "meeting",
          },
        },
      },
    );
  }
  const noShows = attendees.filter((a) => a.attendance === "no_show").map((a) => a.leadId);
  if (noShows.length > 0) {
    await SalesLead.updateMany(
      {
        _id: { $in: noShows.filter((x) => Types.ObjectId.isValid(x)) },
        developerId: actor.developerId,
      },
      {
        $push: {
          notes: {
            text: "Did not come to the site visit",
            byUserId: actor.userId,
            at: now,
            kind: "system",
          },
        },
      },
    );
  }
  if (row.kind === "site_visit") {
    // 08:00 Nairobi time the next morning.
    const next = new Date(new Date(row.startsAt).getTime() + DAY_MS);
    const morning = new Date(
      Date.UTC(next.getUTCFullYear(), next.getUTCMonth(), next.getUTCDate(), 5, 0, 0),
    );
    const ids: string[] = [];
    for (const a of attendees) {
      const task = await createTask(
        { ...actor },
        {
          title: `Follow up: ${a.name}${a.attendance === "no_show" ? " (did not come)" : ""}`,
          assigneeUserId: row.hostUserId,
          dueAt: morning,
          kind: "visit_follow_up",
          leadId: a.leadId,
          developmentId: row.developmentId ?? "",
          dedupeKey: `visit:${String(row._id)}:${a.leadId}`,
          system: true,
        },
      ).catch(() => null);
      if (task) ids.push(task.id);
    }
    if (ids.length)
      await SalesMeeting.updateOne({ _id: row._id }, { $set: { followUpTaskIds: ids } });
  }
}

// ------------------------------------------------------------------ sales tasks

export interface TaskInput {
  title: string;
  details?: string;
  assigneeUserId?: string;
  dueAt?: Date | null;
  kind?: "general" | "follow_up" | "call" | "document" | "payment" | "visit_follow_up" | "approval";
  leadId?: string;
  clientId?: string;
  reservationId?: string;
  developmentId?: string;
  dedupeKey?: string;
  /** Made by the system (no permission check). */
  system?: boolean;
}

export async function createTask(actor: CrmActor, input: TaskInput): Promise<{ id: string }> {
  if (!input.system) requireCan(actor, "tasks_manage");
  await connectToDatabase();
  const assignee = input.assigneeUserId ?? actor.userId;
  if (!input.system && assignee !== actor.userId) await checkHost(actor.developerId, assignee);
  try {
    const created = (await SalesTask.create({
      developerId: actor.developerId,
      developmentId: input.developmentId ?? "",
      title: input.title,
      details: input.details ?? "",
      assigneeUserId: assignee,
      dueAt: input.dueAt ?? null,
      kind: input.kind ?? "general",
      leadId: input.leadId ?? "",
      clientId: input.clientId ?? "",
      reservationId: input.reservationId ?? "",
      dedupeKey: input.dedupeKey ?? "",
      createdByUserId: input.system ? "system" : actor.userId,
    })) as { _id: unknown };
    const id = String(created._id);
    if (assignee !== actor.userId || input.system) {
      await notifyUser(assignee, {
        type: "crm:task",
        title: "New task",
        body: input.title,
        localize: (t) => ({ title: t("New task"), body: input.title }),
        data: { eventId: `${id}:assigned`, taskId: id },
        link:
          assignee === actor.developerId
            ? `${OFFICE_PATH}?tab=tasks`
            : `${STAFF_OFFICE_PATH}?tab=tasks`,
        channels: ["in-app"],
      });
    }
    return { id };
  } catch (error) {
    if (error && typeof error === "object" && (error as { code?: number }).code === 11000) {
      throw new CrmError("This task already exists.", 409);
    }
    throw error;
  }
}

export interface TaskView {
  id: string;
  title: string;
  details: string;
  assigneeUserId: string;
  assigneeName: string;
  dueAt: string | null;
  status: "open" | "done" | "cancelled";
  kind: string;
  leadId: string;
  clientId: string;
  reservationId: string;
  overdue: boolean;
}

/** The planner: my tasks, or everyone's for those who manage tasks. */
export async function listTasks(
  actor: CrmActor,
  filter: { mine?: boolean; status?: "open" | "done" } = {},
): Promise<TaskView[]> {
  await connectToDatabase();
  const query: Record<string, unknown> = { developerId: actor.developerId };
  if (filter.mine || !can(actor, "tasks_manage")) query.assigneeUserId = actor.userId;
  query.status = filter.status ?? "open";
  const rows = (await SalesTask.find(query)
    .sort({ dueAt: 1, createdAt: -1 })
    .limit(500)
    .lean()) as {
    _id: unknown;
    title: string;
    details?: string;
    assigneeUserId: string;
    dueAt?: Date | null;
    status: "open" | "done" | "cancelled";
    kind: string;
    leadId?: string;
    clientId?: string;
    reservationId?: string;
  }[];
  const people = await names(rows.map((r) => r.assigneeUserId));
  const now = Date.now();
  return rows.map((r) => ({
    id: String(r._id),
    title: r.title,
    details: r.details ?? "",
    assigneeUserId: r.assigneeUserId,
    assigneeName: people.get(r.assigneeUserId) ?? "",
    dueAt: r.dueAt ? new Date(r.dueAt).toISOString() : null,
    status: r.status,
    kind: r.kind,
    leadId: r.leadId ?? "",
    clientId: r.clientId ?? "",
    reservationId: r.reservationId ?? "",
    overdue: r.status === "open" && Boolean(r.dueAt) && new Date(r.dueAt as Date).getTime() < now,
  }));
}

export async function setTaskStatus(
  actor: CrmActor,
  id: string,
  status: "open" | "done" | "cancelled",
): Promise<void> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new CrmError("Task not found", 404);
  const match: Record<string, unknown> = { _id: id, developerId: actor.developerId };
  if (!can(actor, "tasks_manage")) match.assigneeUserId = actor.userId;
  const result = await SalesTask.updateOne(match, {
    $set: { status, doneAt: status === "done" ? new Date() : null },
  });
  if ((result?.matchedCount ?? 0) === 0) throw new CrmError("Task not found", 404);
}

// ------------------------------------------------------------------ lobby

export interface LobbyView {
  id: string;
  name: string;
  phone: string;
  purpose: string;
  hostUserId: string;
  hostName: string;
  status: "waiting" | "with_staff" | "served";
  room: string;
  checkedInAt: string;
  via: "desk" | "qr";
  leadId: string;
}

export async function listLobby(actor: CrmActor, day: Date): Promise<LobbyView[]> {
  await connectToDatabase();
  const start = new Date(day.getTime() - 12 * 3_600_000);
  const rows = (await LobbyVisit.find({
    developerId: actor.developerId,
    $or: [{ status: { $ne: "served" } }, { checkedInAt: { $gte: start } }],
  })
    .sort({ checkedInAt: -1 })
    .limit(200)
    .lean()) as {
    _id: unknown;
    name: string;
    phone?: string;
    purpose?: string;
    hostUserId?: string;
    status: LobbyView["status"];
    room?: string;
    checkedInAt: Date;
    via: "desk" | "qr";
    leadId?: string;
  }[];
  const hosts = await names(rows.map((r) => r.hostUserId ?? ""));
  return rows.map((r) => ({
    id: String(r._id),
    name: r.name,
    phone: r.phone ?? "",
    purpose: r.purpose ?? "",
    hostUserId: r.hostUserId ?? "",
    hostName: hosts.get(r.hostUserId ?? "") ?? "",
    status: r.status,
    room: r.room ?? "",
    checkedInAt: new Date(r.checkedInAt).toISOString(),
    via: r.via,
    leadId: r.leadId ?? "",
  }));
}

async function tellHost(developerId: string, hostUserId: string, visitId: string, name: string) {
  if (!hostUserId) return;
  await notifyUser(hostUserId, {
    type: "crm:lobby",
    title: "Visitor waiting",
    body: `${name} is at reception.`,
    localize: (t) => ({
      title: t("Visitor waiting"),
      body: t("{name} is at reception.", { name }),
    }),
    data: { eventId: `${visitId}:host:${hostUserId}`, visitId },
    link:
      hostUserId === developerId ? `${OFFICE_PATH}?tab=lobby` : `${STAFF_OFFICE_PATH}?tab=lobby`,
    channels: ["in-app"],
  });
}

/** Front desk checks a visitor in; the host hears at once. */
export async function checkIn(
  actor: CrmActor,
  input: {
    name: string;
    phone?: string;
    purpose?: string;
    hostUserId?: string;
    developmentId?: string;
  },
): Promise<{ id: string }> {
  requireCan(actor, "lobby_manage");
  await connectToDatabase();
  if (input.hostUserId) await checkHost(actor.developerId, input.hostUserId);
  let leadId = "";
  if (input.phone && input.developmentId) {
    const lead = await captureLead({
      developerId: actor.developerId,
      developmentId: input.developmentId,
      name: input.name,
      phone: input.phone,
      source: "walk_in",
      registeredByUserId: actor.userId,
      assignTo: input.hostUserId,
    }).catch(() => null);
    leadId = lead?.id ?? "";
  }
  const created = (await LobbyVisit.create({
    developerId: actor.developerId,
    name: input.name,
    phone: input.phone ?? "",
    purpose: input.purpose ?? "",
    hostUserId: input.hostUserId ?? "",
    leadId,
    checkedInAt: new Date(),
    via: "desk",
    checkedInByUserId: actor.userId,
  })) as { _id: unknown };
  await tellHost(actor.developerId, input.hostUserId ?? "", String(created._id), input.name);
  return { id: String(created._id) };
}

export async function updateLobby(
  actor: CrmActor,
  id: string,
  input: { status?: "waiting" | "with_staff" | "served"; hostUserId?: string; room?: string },
): Promise<void> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new CrmError("Visitor not found", 404);
  const row = (await LobbyVisit.findOne({ _id: id, developerId: actor.developerId }).lean()) as {
    _id: unknown;
    name: string;
    hostUserId?: string;
  } | null;
  if (!row) throw new CrmError("Visitor not found", 404);
  if (!can(actor, "lobby_manage") && row.hostUserId !== actor.userId) {
    throw new CrmError("Visitor not found", 404);
  }
  const set: Record<string, unknown> = {};
  if (input.status) {
    set.status = input.status;
    if (input.status === "with_staff") set.seenAt = new Date();
    if (input.status === "served") set.servedAt = new Date();
  }
  if (input.room !== undefined) set.room = input.room;
  if (input.hostUserId !== undefined && input.hostUserId !== row.hostUserId) {
    if (!can(actor, "lobby_manage")) throw new CrmError("You don't have access to this.", 403);
    if (input.hostUserId) await checkHost(actor.developerId, input.hostUserId);
    set.hostUserId = input.hostUserId;
  }
  await LobbyVisit.updateOne({ _id: row._id }, { $set: set });
  if (set.hostUserId) await tellHost(actor.developerId, String(set.hostUserId), id, row.name);
}

// ------------------------------------------------------------------ office QR code

/** The office QR code's secret (made once; the developer can change it). */
export async function officeCode(actor: CrmActor, renew = false): Promise<string> {
  await connectToDatabase();
  const books = (await DeveloperBooks.findOneAndUpdate(
    { developerId: actor.developerId },
    { $setOnInsert: { developerId: actor.developerId } },
    { upsert: true, new: true },
  ).lean()) as { officeCode?: string };
  if (books.officeCode && !renew) return books.officeCode;
  if (renew && actor.kind !== "developer")
    throw new CrmError("Only the developer can do this.", 403);
  const code = randomBytes(9).toString("base64url");
  await DeveloperBooks.updateOne(
    { developerId: actor.developerId },
    { $set: { officeCode: code } },
  );
  return code;
}

/** Public: the office named by its QR code, and its projects for the form. */
export async function officeByCode(code: string): Promise<{
  developerId: string;
  name: string;
  projects: { id: string; name: string }[];
} | null> {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(code)) return null;
  await connectToDatabase();
  const books = (await DeveloperBooks.findOne({ officeCode: code })
    .select("developerId")
    .lean()) as { developerId: string } | null;
  if (!books) return null;
  const [developer, projects] = await Promise.all([
    User.findById(books.developerId).select("name isActive").lean() as Promise<{
      name?: string;
      isActive?: boolean;
    } | null>,
    Development.find({ developerId: books.developerId, status: { $ne: "handed_over" } })
      .select("name")
      .sort({ name: 1 })
      .lean() as Promise<{ _id: unknown; name: string }[]>,
  ]);
  if (!developer?.isActive) return null;
  return {
    developerId: books.developerId,
    name: developer.name ?? "",
    projects: projects.map((p) => ({ id: String(p._id), name: p.name })),
  };
}

/** Public: a visitor scans the office QR code and checks in (a lead is made when a project is chosen). */
export async function qrCheckIn(input: {
  code: string;
  name: string;
  phone: string;
  developmentId?: string;
  purpose?: string;
  marketingConsent?: boolean;
}): Promise<{ ok: true }> {
  const office = await officeByCode(input.code);
  if (!office) throw new CrmError("This code is not valid.", 404);
  const project =
    input.developmentId && office.projects.some((p) => p.id === input.developmentId)
      ? input.developmentId
      : "";
  const phone = leadPhone(input.phone, "KE");
  if (!phone) throw new CrmError("Enter a valid mobile number with its country code", 400);
  let leadId = "";
  let hostUserId = "";
  if (project) {
    const lead = await captureLead({
      developerId: office.developerId,
      developmentId: project,
      name: input.name,
      phone,
      source: "office_qr",
      marketingConsent: input.marketingConsent,
    });
    leadId = lead.id;
    hostUserId = lead.assignedToUserId;
  }
  const created = (await LobbyVisit.create({
    developerId: office.developerId,
    name: input.name,
    phone,
    purpose: input.purpose ?? "",
    hostUserId,
    leadId,
    checkedInAt: new Date(),
    via: "qr",
  })) as { _id: unknown };
  const id = String(created._id);
  // Front desk and the host hear about the visitor.
  const { salesStaffWith } = await import("@/lib/crm/team");
  const desk = await salesStaffWith(office.developerId, "lobby_manage");
  for (const userId of new Set([...desk, hostUserId].filter(Boolean))) {
    await tellHost(office.developerId, userId, id, input.name);
  }
  await recordAudit({
    actor: { userId: "public", role: "public" },
    action: "crm.lobby_qr_check_in",
    entityType: "lobby_visit",
    entityId: id,
  });
  return { ok: true };
}
