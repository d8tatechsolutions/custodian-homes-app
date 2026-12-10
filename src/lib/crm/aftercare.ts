import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { type CrmActor, CrmError, requireCan } from "@/lib/crm/actor";
import { requestApproval } from "@/lib/crm/approvals";
import { loadBooking, settingsOf } from "@/lib/crm/stock";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { sendSms, smsText } from "@/lib/sms";
import { isPropertyImageUrl } from "@/lib/upload-rules";
import { Defect, Snag } from "@/models/crm/Aftercare";
import { Development, Reservation } from "@/models/Development";
import { Unit } from "@/models/Unit";
import { Vendor } from "@/models/Vendor";

/**
 * Handover and aftercare (CRM phase 6, decisions 2026-12-10):
 *
 * - Snags are listed before handover and the buyer signs each one off. Keys
 *   can't be handed over while any is open, unless the developer overrides
 *   with a reason (audited), directly or by approving a request.
 * - Defects are logged by the buyer (with photos) within the Defects Liability
 *   Period (6 months by default) and get a fix time (urgent 48 hours, normal
 *   14 days). Staff send them to a Service provider (no contractor accounts);
 *   the buyer confirms the fix. A daily job flags late ones.
 */

export const AFTERCARE_PATH = "/dashboard/admin/sales/aftercare";
export const BUYER_PATH = "/dashboard/member/purchases";
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

function checkPhotos(photos: string[] | undefined) {
  if ((photos ?? []).length > 8) throw new CrmError("Add at most 8 photos", 400);
  for (const photo of photos ?? []) {
    if (!isPropertyImageUrl(photo)) throw new CrmError("Upload the photos here", 400);
  }
}

// ------------------------------------------------------------------ snags

export async function addSnag(
  actor: CrmActor,
  input: {
    reservationId: string;
    title: string;
    details?: string;
    room?: string;
    photos?: string[];
  },
): Promise<{ id: string }> {
  requireCan(actor, "aftercare_manage");
  const booking = await loadBooking(actor, input.reservationId);
  if (booking.status !== "confirmed" && booking.status !== "sold") {
    throw new CrmError("This booking can't be changed now.", 409);
  }
  checkPhotos(input.photos);
  const now = new Date();
  const created = (await Snag.create({
    developerId: actor.developerId,
    developmentId: booking.developmentId,
    reservationId: input.reservationId,
    unitId: booking.unitId,
    title: input.title,
    details: input.details ?? "",
    room: input.room ?? "",
    photos: input.photos ?? [],
    createdByUserId: actor.userId,
    timeline: [{ at: now, byUserId: actor.userId, status: "open" }],
  })) as { _id: unknown };
  return { id: String(created._id) };
}

/** Staff mark a snag fixed; the buyer (or staff for a buyer without an account) signs it off. */
export async function markSnagFixed(actor: CrmActor, id: string, note?: string): Promise<void> {
  requireCan(actor, "aftercare_manage");
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new CrmError("Snag not found", 404);
  const now = new Date();
  const row = (await Snag.findOneAndUpdate(
    { _id: id, developerId: actor.developerId, status: "open" },
    {
      $set: { status: "fixed", fixedAt: now },
      $push: { timeline: { at: now, byUserId: actor.userId, status: "fixed", note: note ?? "" } },
    },
  ).lean()) as { reservationId: string; title: string } | null;
  if (!row) throw new CrmError("This snag can't be changed now.", 409);
  const booking = (await Reservation.findById(row.reservationId).select("buyerUserId").lean()) as {
    buyerUserId?: string;
  } | null;
  if (booking?.buyerUserId) {
    await notifyUser(booking.buyerUserId, {
      type: "crm:handover",
      title: "Snag fixed: please check",
      body: row.title,
      localize: (t) => ({ title: t("Snag fixed: please check"), body: row.title }),
      data: { eventId: `${id}:fixed:${now.getTime()}` },
      link: BUYER_PATH,
      channels: ["in-app", "email"],
    });
  }
}

/** The buyer signs a fixed snag off, or sends it back (reopen). */
export async function buyerSnag(
  buyerUserId: string,
  id: string,
  input: { accept: boolean; note?: string },
): Promise<void> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new CrmError("Snag not found", 404);
  const row = (await Snag.findById(id).lean()) as { reservationId: string; status: string } | null;
  if (!row) throw new CrmError("Snag not found", 404);
  const owns = await Reservation.exists({ _id: row.reservationId, buyerUserId });
  if (!owns || !buyerUserId) throw new CrmError("Snag not found", 404);
  const now = new Date();
  const result = await Snag.updateOne(
    { _id: id, status: "fixed" },
    input.accept
      ? {
          $set: { status: "signed_off", signedOffAt: now, signedOffByUserId: buyerUserId },
          $push: {
            timeline: {
              at: now,
              byUserId: buyerUserId,
              status: "signed_off",
              note: input.note ?? "",
            },
          },
        }
      : {
          $set: { status: "open", fixedAt: null },
          $push: {
            timeline: { at: now, byUserId: buyerUserId, status: "open", note: input.note ?? "" },
          },
        },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new CrmError("This snag can't be changed now.", 409);
}

/** Staff sign off for a buyer who has no account (recorded as staff). */
export async function staffSignOffSnag(actor: CrmActor, id: string, note: string): Promise<void> {
  requireCan(actor, "aftercare_manage");
  await connectToDatabase();
  const now = new Date();
  const row = (await Snag.findOne({ _id: id, developerId: actor.developerId }).lean()) as {
    reservationId: string;
  } | null;
  if (!row) throw new CrmError("Snag not found", 404);
  const booking = (await Reservation.findById(row.reservationId).select("buyerUserId").lean()) as {
    buyerUserId?: string;
  } | null;
  if (booking?.buyerUserId) throw new CrmError("The buyer signs this off on their page.", 409);
  const result = await Snag.updateOne(
    { _id: id, status: "fixed" },
    {
      $set: { status: "signed_off", signedOffAt: now, signedOffByUserId: actor.userId },
      $push: { timeline: { at: now, byUserId: actor.userId, status: "signed_off", note } },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new CrmError("This snag can't be changed now.", 409);
}

export async function listSnags(reservationId: string) {
  await connectToDatabase();
  const rows = (await Snag.find({ reservationId }).sort({ createdAt: 1 }).lean()) as {
    _id: unknown;
    title: string;
    details?: string;
    room?: string;
    photos?: string[];
    status: "open" | "fixed" | "signed_off";
    createdAt?: Date;
    signedOffAt?: Date | null;
  }[];
  return rows.map((r) => ({
    id: String(r._id),
    title: r.title,
    details: r.details ?? "",
    room: r.room ?? "",
    photos: r.photos ?? [],
    status: r.status,
    createdAt: new Date(r.createdAt ?? Date.now()).toISOString(),
    signedOffAt: r.signedOffAt ? new Date(r.signedOffAt).toISOString() : null,
  }));
}

// ------------------------------------------------------------------ keys

/**
 * Keys handed over. Blocked while snags are open, unless the developer gives a
 * reason (override, audited). Staff ask through an approval.
 */
export async function handKeysOver(
  developerId: string,
  input: { reservationId: string; byUserId: string; overrideReason?: string },
): Promise<void> {
  await connectToDatabase();
  const booking = (await Reservation.findOne({ _id: input.reservationId, developerId }).lean()) as {
    _id: unknown;
    status: string;
    buyerUserId?: string;
    keysHandedAt?: Date | null;
  } | null;
  if (!booking) throw new CrmError("Booking not found", 404);
  if (booking.status !== "sold") throw new CrmError("Keys follow the signed sale agreement.", 409);
  if (booking.keysHandedAt) throw new CrmError("The keys were already handed over.", 409);
  const open = await Snag.countDocuments({
    reservationId: input.reservationId,
    status: { $ne: "signed_off" },
  });
  if (open > 0 && !input.overrideReason?.trim()) {
    throw new CrmError("Snags are still open. The buyer signs them off first.", 409);
  }
  const now = new Date();
  await Reservation.updateOne(
    { _id: booking._id, keysHandedAt: null },
    {
      $set: {
        keysHandedAt: now,
        ...(open > 0
          ? { keysOverride: { byUserId: input.byUserId, reason: input.overrideReason, at: now } }
          : {}),
      },
    },
  );
  await recordAudit({
    actor: { userId: input.byUserId, role: "admin" },
    action: open > 0 ? "crm.keys_handed_override" : "crm.keys_handed",
    entityType: "reservation",
    entityId: input.reservationId,
    after: { openSnags: open, reason: input.overrideReason ?? "" },
  });
  if (booking.buyerUserId) {
    await notifyUser(booking.buyerUserId, {
      type: "crm:handover",
      title: "Welcome home",
      body: "Your keys were handed over. You can report any defect from your Purchases page.",
      localize: (t) => ({
        title: t("Welcome home"),
        body: t("Your keys were handed over. You can report any defect from your Purchases page."),
      }),
      data: { eventId: `${input.reservationId}:keys` },
      link: BUYER_PATH,
      channels: ["in-app", "email"],
    });
  }
}

/** Keys from the CRM screen: the developer directly; staff without open snags, or by request. */
export async function keysFromCrm(
  actor: CrmActor,
  input: { reservationId: string; overrideReason?: string },
): Promise<{ requested: boolean }> {
  requireCan(actor, "aftercare_manage");
  const booking = await loadBooking(actor, input.reservationId);
  if (actor.kind === "developer") {
    await handKeysOver(actor.developerId, { ...input, byUserId: actor.userId });
    return { requested: false };
  }
  const open = await Snag.countDocuments({
    reservationId: input.reservationId,
    status: { $ne: "signed_off" },
  });
  if (open === 0) {
    await handKeysOver(actor.developerId, {
      reservationId: input.reservationId,
      byUserId: actor.userId,
    });
    return { requested: false };
  }
  if (!input.overrideReason?.trim()) {
    throw new CrmError("Snags are still open. The buyer signs them off first.", 409);
  }
  await requestApproval(actor, {
    kind: "handover_override",
    developmentId: booking.developmentId,
    reservationId: input.reservationId,
    reason: input.overrideReason,
  });
  return { requested: true };
}

// ------------------------------------------------------------------ defects

interface DefectRow {
  _id: unknown;
  developerId: string;
  developmentId: string;
  reservationId: string;
  unitId: string;
  buyerUserId?: string;
  title: string;
  details?: string;
  photos?: string[];
  urgency: "urgent" | "normal";
  dueAt: Date;
  vendorId?: string;
  status: "open" | "assigned" | "fixed" | "closed" | "rejected";
  createdAt?: Date;
  timeline?: { at: Date; status: string; note?: string }[];
}

/** The defects period for a booking: from the keys (or completion) for the project's months. */
async function defectsWindow(booking: {
  developmentId: string;
  keysHandedAt?: Date | null;
}): Promise<{ until: Date | null; settings: ReturnType<typeof settingsOf>; name: string }> {
  const project = (await Development.findById(booking.developmentId)
    .select("name sales completedAt")
    .lean()) as { name: string; sales?: Record<string, never>; completedAt?: Date | null } | null;
  const settings = settingsOf(project ?? {});
  const start = booking.keysHandedAt ?? project?.completedAt ?? null;
  if (!start) return { until: null, settings, name: project?.name ?? "" };
  const until = new Date(start);
  until.setUTCMonth(until.getUTCMonth() + settings.defectsMonths);
  return { until, settings, name: project?.name ?? "" };
}

/** The buyer reports a defect (with photos) within the defects period. */
export async function reportDefect(
  buyerUserId: string,
  input: {
    reservationId: string;
    title: string;
    details?: string;
    photos?: string[];
    urgency: "urgent" | "normal";
  },
): Promise<{ id: string; dueAt: Date }> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(input.reservationId) || !buyerUserId) {
    throw new CrmError("Purchase not found", 404);
  }
  const booking = (await Reservation.findOne({ _id: input.reservationId, buyerUserId }).lean()) as {
    _id: unknown;
    developerId: string;
    developmentId: string;
    unitId: string;
    status: string;
    keysHandedAt?: Date | null;
  } | null;
  if (!booking || booking.status !== "sold") throw new CrmError("Purchase not found", 404);
  if (!booking.keysHandedAt)
    throw new CrmError("Defects are reported after the keys are handed over.", 409);
  const { until, settings, name } = await defectsWindow(booking);
  const now = new Date();
  if (!until || now > until) throw new CrmError("The defects period for this home has ended.", 409);
  checkPhotos(input.photos);
  const dueAt =
    input.urgency === "urgent"
      ? new Date(now.getTime() + settings.urgentFixHours * HOUR_MS)
      : new Date(now.getTime() + settings.normalFixDays * DAY_MS);
  const created = (await Defect.create({
    developerId: booking.developerId,
    developmentId: booking.developmentId,
    reservationId: input.reservationId,
    unitId: booking.unitId,
    buyerUserId,
    createdByUserId: buyerUserId,
    title: input.title,
    details: input.details ?? "",
    photos: input.photos ?? [],
    urgency: input.urgency,
    dueAt,
    timeline: [{ at: now, byUserId: buyerUserId, status: "open" }],
  })) as { _id: unknown };
  const id = String(created._id);
  const { salesStaffWith } = await import("@/lib/crm/team");
  const staff = await salesStaffWith(booking.developerId, "aftercare_manage");
  const urgent = input.urgency === "urgent";
  for (const userId of new Set([booking.developerId, ...staff])) {
    await notifyUser(userId, {
      type: "crm:defect",
      title: urgent ? "Urgent defect reported" : "Defect reported",
      body: `${input.title} (${name})`,
      localize: (t) => ({
        title: t(urgent ? "Urgent defect reported" : "Defect reported"),
        body: `${input.title} (${name})`,
      }),
      data: { eventId: `${id}:reported:${userId}`, defectId: id },
      link:
        userId === booking.developerId ? AFTERCARE_PATH : "/dashboard/caretaker/sales/aftercare",
      channels: ["in-app", "email"],
    });
  }
  return { id, dueAt };
}

/** Staff send a defect to one of the developer's Service providers (texted when SMS is on). */
export async function assignDefect(
  actor: CrmActor,
  id: string,
  input: { vendorId: string; note?: string },
): Promise<void> {
  requireCan(actor, "aftercare_manage");
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(input.vendorId)) {
    throw new CrmError("Defect not found", 404);
  }
  const vendor = (await Vendor.findOne({
    _id: input.vendorId,
    ownerId: actor.developerId,
    isActive: { $ne: false },
  }).lean()) as { name: string; phone: string } | null;
  if (!vendor) throw new CrmError("Choose one of your service providers", 400);
  const now = new Date();
  const row = (await Defect.findOneAndUpdate(
    { _id: id, developerId: actor.developerId, status: { $in: ["open", "assigned"] } },
    {
      $set: { status: "assigned", vendorId: input.vendorId },
      $push: {
        timeline: {
          at: now,
          byUserId: actor.userId,
          status: "assigned",
          note: `${vendor.name}${input.note ? `: ${input.note}` : ""}`,
        },
      },
    },
  ).lean()) as DefectRow | null;
  if (!row) throw new CrmError("This defect can't be changed now.", 409);
  const unit = (await Unit.findById(row.unitId).select("name").lean()) as { name?: string } | null;
  await sendSms(
    vendor.phone,
    smsText(`Defect: ${row.title}`, `Unit ${unit?.name ?? ""}. ${input.note ?? ""}`),
  );
}

export async function setDefectStatus(
  actor: CrmActor,
  id: string,
  input: { status: "fixed" | "rejected"; note?: string },
): Promise<void> {
  requireCan(actor, "aftercare_manage");
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new CrmError("Defect not found", 404);
  if (input.status === "rejected" && !input.note?.trim()) throw new CrmError("Say why", 400);
  const now = new Date();
  const row = (await Defect.findOneAndUpdate(
    { _id: id, developerId: actor.developerId, status: { $in: ["open", "assigned"] } },
    {
      $set: {
        status: input.status,
        ...(input.status === "fixed" ? { fixedAt: now } : { closedAt: now }),
      },
      $push: {
        timeline: { at: now, byUserId: actor.userId, status: input.status, note: input.note ?? "" },
      },
    },
  ).lean()) as DefectRow | null;
  if (!row) throw new CrmError("This defect can't be changed now.", 409);
  if (row.buyerUserId) {
    const fixed = input.status === "fixed";
    await notifyUser(row.buyerUserId, {
      type: "crm:defect",
      title: fixed ? "Defect fixed: please confirm" : "Defect not accepted",
      body: fixed ? row.title : `${row.title}: ${input.note ?? ""}`,
      localize: (t) => ({
        title: t(fixed ? "Defect fixed: please confirm" : "Defect not accepted"),
        body: fixed ? row.title : `${row.title}: ${input.note ?? ""}`,
      }),
      data: { eventId: `${id}:${input.status}:${now.getTime()}` },
      link: BUYER_PATH,
      channels: ["in-app", "email"],
    });
  }
}

/** The buyer confirms the fix (closed) or says it is not fixed (back to assigned). */
export async function buyerConfirmDefect(
  buyerUserId: string,
  id: string,
  input: { fixed: boolean; note?: string },
): Promise<void> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id) || !buyerUserId) throw new CrmError("Defect not found", 404);
  const now = new Date();
  const result = await Defect.updateOne(
    { _id: id, buyerUserId, status: "fixed" },
    input.fixed
      ? {
          $set: { status: "closed", closedAt: now },
          $push: {
            timeline: { at: now, byUserId: buyerUserId, status: "closed", note: input.note ?? "" },
          },
        }
      : {
          $set: { status: "assigned", fixedAt: null },
          $push: {
            timeline: {
              at: now,
              byUserId: buyerUserId,
              status: "reopened",
              note: input.note ?? "",
            },
          },
        },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new CrmError("This defect can't be changed now.", 409);
}

export interface DefectView {
  id: string;
  reservationId: string;
  projectName: string;
  unitName: string;
  title: string;
  details: string;
  photos: string[];
  urgency: "urgent" | "normal";
  dueAt: string;
  late: boolean;
  status: DefectRow["status"];
  vendorId: string;
  vendorName: string;
  createdAt: string;
  timeline: { at: string; status: string; note: string }[];
}

async function defectViews(rows: DefectRow[]): Promise<DefectView[]> {
  const [projects, units, vendors] = await Promise.all([
    Development.find({ _id: { $in: [...new Set(rows.map((r) => r.developmentId))] } })
      .select("name")
      .lean() as Promise<{ _id: unknown; name: string }[]>,
    Unit.find({ _id: { $in: rows.map((r) => r.unitId) } })
      .select("name blockName")
      .lean() as Promise<{ _id: unknown; name: string; blockName?: string }[]>,
    Vendor.find({
      _id: { $in: rows.map((r) => r.vendorId).filter((v) => v && Types.ObjectId.isValid(v)) },
    })
      .select("name")
      .lean() as Promise<{ _id: unknown; name: string }[]>,
  ]);
  const p = new Map(projects.map((x) => [String(x._id), x.name]));
  const u = new Map(
    units.map((x) => [String(x._id), [x.name, x.blockName].filter(Boolean).join(" · ")]),
  );
  const v = new Map(vendors.map((x) => [String(x._id), x.name]));
  const now = Date.now();
  return rows.map((r) => ({
    id: String(r._id),
    reservationId: r.reservationId,
    projectName: p.get(r.developmentId) ?? "",
    unitName: u.get(r.unitId) ?? "",
    title: r.title,
    details: r.details ?? "",
    photos: r.photos ?? [],
    urgency: r.urgency,
    dueAt: new Date(r.dueAt).toISOString(),
    late: ["open", "assigned"].includes(r.status) && new Date(r.dueAt).getTime() < now,
    status: r.status,
    vendorId: r.vendorId ?? "",
    vendorName: v.get(r.vendorId ?? "") ?? "",
    createdAt: new Date(r.createdAt ?? now).toISOString(),
    timeline: (r.timeline ?? []).map((t) => ({
      at: new Date(t.at).toISOString(),
      status: t.status,
      note: t.note ?? "",
    })),
  }));
}

export async function listDefects(
  actor: CrmActor,
  filter: { open?: boolean; developmentId?: string } = {},
): Promise<DefectView[]> {
  requireCan(actor, "aftercare_manage");
  await connectToDatabase();
  const query: Record<string, unknown> = { developerId: actor.developerId };
  if (filter.open) query.status = { $in: ["open", "assigned", "fixed"] };
  if (filter.developmentId) query.developmentId = filter.developmentId;
  const rows = (await Defect.find(query).sort({ dueAt: 1 }).limit(500).lean()) as DefectRow[];
  return defectViews(rows);
}

export async function buyerDefects(buyerUserId: string): Promise<DefectView[]> {
  await connectToDatabase();
  if (!buyerUserId) return [];
  const rows = (await Defect.find({ buyerUserId })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean()) as DefectRow[];
  return defectViews(rows);
}

/** Daily: defects past their fix time alert the developer and aftercare staff (once). */
export async function runDefectAlerts(now: Date): Promise<{ alerted: number }> {
  await connectToDatabase();
  const late = (await Defect.find({
    status: { $in: ["open", "assigned"] },
    dueAt: { $lte: now },
    overdueNotifiedAt: null,
  })
    .limit(500)
    .lean()) as DefectRow[];
  const { salesStaffWith } = await import("@/lib/crm/team");
  let alerted = 0;
  for (const row of late) {
    const claimed = await Defect.updateOne(
      { _id: row._id, overdueNotifiedAt: null },
      { $set: { overdueNotifiedAt: now } },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) continue;
    alerted += 1;
    const staff = await salesStaffWith(row.developerId, "aftercare_manage");
    for (const userId of new Set([row.developerId, ...staff])) {
      await notifyUser(userId, {
        type: "crm:defect",
        title: "Defect past its fix time",
        body: row.title,
        localize: (t) => ({ title: t("Defect past its fix time"), body: row.title }),
        data: { eventId: `${String(row._id)}:late:${userId}` },
        link: userId === row.developerId ? AFTERCARE_PATH : "/dashboard/caretaker/sales/aftercare",
        channels: ["in-app", "email"],
      });
    }
  }
  return { alerted };
}
