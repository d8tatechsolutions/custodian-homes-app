import { MANAGER_PERMISSIONS } from "@/lib/authorization-policy";
import { getAppUrl } from "@/lib/brand";
import { escapeHtml } from "@/lib/email";
import { getStaffIdsForOwner } from "@/lib/managed-owner";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { ManagerAppointment, type RentPayee } from "@/models/ManagerAppointment";
import { Property } from "@/models/Property";
import { Task } from "@/models/Task";
import { User } from "@/models/User";

/**
 * Property managers (client decision 2026-12-03). An owner appoints a manager
 * for one of their properties with a fee and a choice of where rent is paid;
 * the manager accepts. Accepting opens an owner-level access record limited to
 * MANAGER_PERMISSIONS (no deleting, ownership or broker approvals). Only the
 * owner (or the system administrator) ends it; ending it also ends the access
 * of the staff the manager put on the property, and their open tasks go back by
 * the owner-fallback rule.
 */

export class AppointmentError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AppointmentError";
  }
}

const MANAGEMENT_PATH = "/dashboard/admin/management";
const FINISHED_TASK_STATUSES = ["done", "cancelled"];

export interface AppointmentRow {
  _id: unknown;
  propertyId: string;
  ownerId: string;
  managerUserId: string;
  status: string;
  feePercent: number;
  rentTo: RentPayee;
  assignmentId?: string;
  note?: string;
  invitedByUserId: string;
  respondedAt?: Date | null;
  endedAt?: Date | null;
  endReason?: string;
  createdAt?: Date;
}

function isDuplicateKey(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { code?: number }).code === 11000);
}

async function nameOf(userId: string, fallback: string): Promise<string> {
  const row = (await User.findById(userId).select("name").lean()) as { name?: string } | null;
  return row?.name?.trim() || fallback;
}

async function titleOf(propertyId: string): Promise<string> {
  const row = (await Property.findById(propertyId).select("title").lean()) as {
    title?: string;
  } | null;
  return row?.title?.trim() || "a property";
}

/** The running appointment on a property, if any. */
export async function activeAppointmentFor(propertyId: string): Promise<AppointmentRow | null> {
  if (!propertyId) return null;
  await connectToDatabase();
  return (await ManagerAppointment.findOne({
    propertyId,
    status: "active",
  }).lean()) as AppointmentRow | null;
}

/**
 * Whose M-Pesa account tenants pay on this property: the manager's when the
 * owner chose so for a running appointment, otherwise the owner's.
 */
export async function rentPayeeUserId(propertyId: string, ownerId: string): Promise<string> {
  const appointment = await activeAppointmentFor(propertyId);
  return appointment?.rentTo === "manager" ? appointment.managerUserId : ownerId;
}

export async function appointManager(input: {
  ownerId: string;
  propertyId: string;
  managerUserId: string;
  feePercent: number;
  rentTo: RentPayee;
  note?: string;
  invitedByUserId: string;
}): Promise<{ id: string }> {
  await connectToDatabase();
  const property = (await Property.findById(input.propertyId).select("ownerId title").lean()) as {
    ownerId?: string;
    title?: string;
  } | null;
  if (!property || property.ownerId !== input.ownerId) {
    throw new AppointmentError("Property not found", 404);
  }
  if (input.managerUserId === input.ownerId) {
    throw new AppointmentError("You can't appoint yourself.", 400);
  }
  const manager = (await User.findById(input.managerUserId)
    .select("name role accountType isActive isVerified")
    .lean()) as {
    name?: string;
    role?: string;
    accountType?: string;
    isActive?: boolean;
    isVerified?: boolean;
  } | null;
  if (
    !manager?.isActive ||
    manager.isVerified === false ||
    manager.role !== "admin" ||
    manager.accountType !== "manager"
  ) {
    throw new AppointmentError("No property manager account was found for that contact.", 404);
  }

  let created: { _id: unknown };
  try {
    created = await ManagerAppointment.create({
      propertyId: input.propertyId,
      ownerId: input.ownerId,
      managerUserId: input.managerUserId,
      feePercent: input.feePercent,
      rentTo: input.rentTo,
      note: input.note ?? "",
      invitedByUserId: input.invitedByUserId,
      status: "pending",
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new AppointmentError(
        "This property already has a manager or an open appointment.",
        409,
      );
    }
    throw error;
  }

  const id = String(created._id);
  const owner = await nameOf(input.ownerId, "An owner");
  const home = property.title?.trim() || "a property";
  await notifyUser(input.managerUserId, {
    type: "manager:appointment",
    title: "Management request",
    body: `${owner} asked you to manage ${home}. Accept or decline on your Management page.`,
    data: { eventId: `${id}:pending`, appointmentId: id },
    link: MANAGEMENT_PATH,
    channels: ["in-app", "email"],
    email: {
      subjectPrefix: "You have a management request",
      content: `
        <p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">Hi there,</p>
        <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;"><strong>${escapeHtml(owner)}</strong> asked you to manage <strong>${escapeHtml(home)}</strong> for a fee of ${input.feePercent}% of the rent collected. Nothing changes until you accept.</p>
        <p style="text-align: center; margin: 32px 0;"><a href="{{APP_URL}}" style="font-weight: 600;">Review the request</a></p>
      `,
      text: `${owner} asked you to manage ${home}. Review it at ${getAppUrl()}${MANAGEMENT_PATH}`,
      linkUrl: `${getAppUrl()}${MANAGEMENT_PATH}`,
    },
    localize: (t) => ({
      title: t("Management request"),
      body: t("{owner} asked you to manage {home}. Accept or decline on your Management page.", {
        owner,
        home,
      }),
      email: {
        subjectPrefix: t("You have a management request"),
        content: `
        <p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">${escapeHtml(t("Hi there,"))}</p>
        <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${t("{owner} asked you to manage {home} for a fee of {fee}% of the rent collected. Nothing changes until you accept.", { owner: `<strong>${escapeHtml(owner)}</strong>`, home: `<strong>${escapeHtml(home)}</strong>`, fee: String(input.feePercent) })}</p>
        <p style="text-align: center; margin: 32px 0;"><a href="{{APP_URL}}" style="font-weight: 600;">${escapeHtml(t("Review the request"))}</a></p>
      `,
        text: `${t("{owner} asked you to manage {home}. Accept or decline on your Management page.", { owner, home })} ${getAppUrl()}${MANAGEMENT_PATH}`,
      },
    }),
  });
  return { id };
}

async function loadFor(id: string, filter: Record<string, unknown>): Promise<AppointmentRow> {
  const row = (await ManagerAppointment.findOne({
    _id: id,
    ...filter,
  }).lean()) as AppointmentRow | null;
  if (!row) throw new AppointmentError("This request is no longer open.", 404);
  return row;
}

async function tellOwner(row: AppointmentRow, accepted: boolean) {
  const manager = await nameOf(row.managerUserId, "The manager");
  const home = await titleOf(row.propertyId);
  const id = String(row._id);
  await notifyUser(row.ownerId, {
    type: "manager:appointment-decided",
    title: accepted ? "Manager accepted" : "Manager declined",
    body: accepted ? `${manager} now manages ${home}.` : `${manager} declined to manage ${home}.`,
    localize: (t) => ({
      title: t(accepted ? "Manager accepted" : "Manager declined"),
      body: t(accepted ? "{manager} now manages {home}." : "{manager} declined to manage {home}.", {
        manager,
        home,
      }),
    }),
    data: { eventId: `${id}:${accepted ? "active" : "declined"}`, appointmentId: id },
    link: MANAGEMENT_PATH,
    channels: ["in-app", "email"],
  });
}

/** The manager accepts: owner-level access, limited to MANAGER_PERMISSIONS. */
export async function acceptAppointment(id: string, managerUserId: string): Promise<void> {
  await connectToDatabase();
  const row = await loadFor(id, { managerUserId, status: "pending" });
  const property = (await Property.findById(row.propertyId).select("ownerId").lean()) as {
    ownerId?: string;
  } | null;
  if (!property || property.ownerId !== row.ownerId) {
    await ManagerAppointment.updateOne(
      { _id: row._id, status: "pending" },
      { $set: { status: "cancelled", respondedAt: new Date() } },
    );
    throw new AppointmentError("This request is no longer open.", 404);
  }

  // Claim the request first so two clicks never open two access records.
  const claimed = await ManagerAppointment.updateOne(
    { _id: row._id, status: "pending" },
    { $set: { status: "active", respondedAt: new Date() } },
  );
  if ((claimed?.modifiedCount ?? 0) === 0) {
    throw new AppointmentError("This request is no longer open.", 404);
  }

  const now = new Date();
  let assignmentId = "";
  try {
    const assignment = (await ManagementAssignment.create({
      principalUserId: managerUserId,
      accessRole: "admin",
      scopeType: "property",
      propertyId: row.propertyId,
      permissions: MANAGER_PERMISSIONS,
      status: "active",
      startsAt: now,
      grantedByUserId: row.ownerId,
      grantedAt: row.createdAt ?? now,
      acceptedAt: now,
      reason: "Property manager appointment",
      source: "invitation",
    })) as { _id: unknown };
    assignmentId = String(assignment._id);
  } catch (error) {
    // Put the request back so the manager can try again.
    await ManagerAppointment.updateOne(
      { _id: row._id, status: "active" },
      { $set: { status: "pending", respondedAt: null } },
    );
    throw error;
  }
  await ManagerAppointment.updateOne({ _id: row._id }, { $set: { assignmentId } });
  await tellOwner(row, true);
}

export async function declineAppointment(id: string, managerUserId: string): Promise<void> {
  await connectToDatabase();
  const row = await loadFor(id, { managerUserId, status: "pending" });
  const result = await ManagerAppointment.updateOne(
    { _id: row._id, status: "pending" },
    { $set: { status: "declined", respondedAt: new Date() } },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new AppointmentError("This request is no longer open.", 404);
  }
  await tellOwner(row, false);
}

/** The owner withdraws a request the manager has not answered. */
export async function cancelAppointment(id: string, ownerId: string): Promise<void> {
  await connectToDatabase();
  const filter = ownerId ? { ownerId, status: "pending" } : { status: "pending" };
  const row = await loadFor(id, filter);
  await ManagerAppointment.updateOne(
    { _id: row._id, status: "pending" },
    { $set: { status: "cancelled", respondedAt: new Date() } },
  );
}

/**
 * The owner (or the system administrator, `ownerId` empty) ends a running
 * appointment: the manager's access ends, and so does the access of the staff
 * the manager put on the property; their open tasks follow the fallback rule.
 */
export async function endAppointment(input: {
  id: string;
  ownerId: string;
  byUserId: string;
  reason?: string;
}): Promise<{ tasksMoved: number }> {
  await connectToDatabase();
  const filter = input.ownerId
    ? { ownerId: input.ownerId, status: "active" }
    : { status: "active" };
  const row = await loadFor(input.id, filter);
  const now = new Date();
  const ended = await ManagerAppointment.updateOne(
    { _id: row._id, status: "active" },
    {
      $set: {
        status: "ended",
        endedAt: now,
        endedByUserId: input.byUserId,
        endReason: input.reason ?? "",
      },
    },
  );
  if ((ended?.modifiedCount ?? 0) === 0) {
    throw new AppointmentError("This appointment has already ended.", 409);
  }

  // The manager, and the manager's own team (not people on the owner's team).
  const [managerTeam, ownerTeam] = await Promise.all([
    Promise.all([
      getStaffIdsForOwner(row.managerUserId, "custodian"),
      getStaffIdsForOwner(row.managerUserId, "caretaker"),
    ]),
    Promise.all([
      getStaffIdsForOwner(row.ownerId, "custodian"),
      getStaffIdsForOwner(row.ownerId, "caretaker"),
    ]),
  ]);
  const ownerSide = new Set(ownerTeam.flat());
  const leaving = [
    ...new Set([row.managerUserId, ...managerTeam.flat().filter((id) => !ownerSide.has(id))]),
  ];
  await ManagementAssignment.updateMany(
    {
      propertyId: row.propertyId,
      status: { $in: ["active", "pending", "suspended"] },
      principalUserId: { $in: leaving },
    },
    {
      $set: {
        status: "revoked",
        revokedByUserId: input.byUserId,
        revokedAt: now,
        reason: "Property manager appointment ended",
      },
    },
  );

  const { ownerFallbackAssignee } = await import("@/lib/maintenance/assignee");
  const open = (await Task.find({
    propertyId: row.propertyId,
    assignedTo: { $in: leaving },
    status: { $nin: FINISHED_TASK_STATUSES },
  })
    .select("_id assignedTo")
    .lean()) as { _id: unknown; assignedTo: string }[];
  for (const task of open) {
    const fallback = await ownerFallbackAssignee(row.propertyId, row.ownerId, now);
    await Task.updateOne(
      { _id: task._id, assignedTo: task.assignedTo },
      {
        $set: fallback
          ? {
              assignee: fallback.assignee,
              assignedTo: fallback.assignedTo,
              assignedToName: fallback.assignedToName,
            }
          : { assignee: null, assignedTo: "", assignedToName: "" },
      },
    );
  }

  const home = await titleOf(row.propertyId);
  const id = String(row._id);
  await notifyUser(row.managerUserId, {
    type: "manager:appointment-ended",
    title: "Management ended",
    body: `Your management of ${home} has ended.`,
    localize: (t) => ({
      title: t("Management ended"),
      body: t("Your management of {home} has ended.", { home }),
    }),
    data: { eventId: `${id}:ended`, appointmentId: id },
    link: MANAGEMENT_PATH,
    channels: ["in-app", "email"],
  });
  return { tasksMoved: open.length };
}

export interface AppointmentView {
  id: string;
  propertyId: string;
  propertyTitle: string;
  ownerId: string;
  ownerName: string;
  managerUserId: string;
  managerName: string;
  status: string;
  feePercent: number;
  rentTo: RentPayee;
  note: string;
  createdAt: string | null;
  respondedAt: string | null;
  endedAt: string | null;
}

const iso = (value?: Date | null) => (value ? new Date(value).toISOString() : null);

/** Appointments on the owner's properties and the ones made to this manager. */
export async function appointmentsFor(
  userId: string,
  all = false,
): Promise<{
  asOwner: AppointmentView[];
  asManager: AppointmentView[];
}> {
  await connectToDatabase();
  const statusFilter = all ? {} : { status: { $in: ["pending", "active"] } };
  const rows = (await ManagerAppointment.find({
    $or: [{ ownerId: userId }, { managerUserId: userId }],
    ...statusFilter,
  })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean()) as AppointmentRow[];
  const userIds = [...new Set(rows.flatMap((r) => [r.ownerId, r.managerUserId]))];
  const propertyIds = [...new Set(rows.map((r) => r.propertyId))];
  const [users, properties] = await Promise.all([
    User.find({ _id: { $in: userIds } })
      .select("name")
      .lean() as Promise<{ _id: unknown; name?: string }[]>,
    Property.find({ _id: { $in: propertyIds } })
      .select("title")
      .lean() as Promise<{ _id: unknown; title?: string }[]>,
  ]);
  const names = new Map(users.map((u) => [String(u._id), u.name?.trim() || ""]));
  const titles = new Map(properties.map((p) => [String(p._id), p.title?.trim() || ""]));
  const view = (r: AppointmentRow): AppointmentView => ({
    id: String(r._id),
    propertyId: r.propertyId,
    propertyTitle: titles.get(r.propertyId) ?? "",
    ownerId: r.ownerId,
    ownerName: names.get(r.ownerId) ?? "",
    managerUserId: r.managerUserId,
    managerName: names.get(r.managerUserId) ?? "",
    status: r.status,
    feePercent: r.feePercent,
    rentTo: r.rentTo,
    note: r.note ?? "",
    createdAt: iso(r.createdAt),
    respondedAt: iso(r.respondedAt),
    endedAt: iso(r.endedAt),
  });
  return {
    asOwner: rows.filter((r) => r.ownerId === userId).map(view),
    asManager: rows.filter((r) => r.managerUserId === userId).map(view),
  };
}

/** When a property is deleted: withdraw an open request and end a running appointment. */
export async function closeAppointmentsForProperty(
  propertyId: string,
  byUserId: string,
): Promise<void> {
  await connectToDatabase();
  const now = new Date();
  await ManagerAppointment.updateMany(
    { propertyId, status: "pending" },
    { $set: { status: "cancelled", respondedAt: now } },
  );
  const active = (await ManagerAppointment.findOne({ propertyId, status: "active" })
    .select("_id")
    .lean()) as { _id: unknown } | null;
  if (active) {
    await endAppointment({
      id: String(active._id),
      ownerId: "",
      byUserId,
      reason: "The property was deleted",
    });
  }
}
