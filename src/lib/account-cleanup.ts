import { recordAudit } from "@/lib/audit-records";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { Application } from "@/models/Application";
import { BrokerProfile } from "@/models/BrokerProfile";
import { Development } from "@/models/Development";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { ManagerAppointment } from "@/models/ManagerAppointment";
import { Notification } from "@/models/Notification";
import { Property } from "@/models/Property";
import { PropertyFavorite } from "@/models/PropertyFavorite";
import { SaleListing } from "@/models/SaleListing";
import { TeamMembership } from "@/models/TeamMembership";
import { Tenant } from "@/models/Tenant";
import { UnitFavorite } from "@/models/UnitFavorite";
import { User } from "@/models/User";
import { Visit } from "@/models/Visit";

/**
 * Unconfirmed, empty accounts (client decision ACC-4, 2026-12-03): an account
 * someone made themselves that never confirmed its email and holds no data is
 * reminded after 7 days and removed after 30. Invited accounts (tenants and
 * staff an owner added) are never removed here, and an account is removed only
 * if its reminder went out at least 23 days earlier, so nobody loses one
 * without notice. Any data at all keeps it.
 */

const DAY_MS = 86_400_000;
export const REMIND_AFTER_DAYS = 7;
export const DELETE_AFTER_DAYS = 30;
const NOTICE_DAYS = DELETE_AFTER_DAYS - REMIND_AFTER_DAYS;
/** Roles a person picks at sign-up (owners, managers and developers are "admin"). */
const SELF_SIGNUP_ROLES = ["member", "admin", "broker"];

/** True when nothing on the platform belongs to or points at this account. */
export async function holdsNoData(userId: string): Promise<boolean> {
  const checks = await Promise.all([
    Property.exists({ ownerId: userId }),
    Tenant.exists({ userId }),
    Application.exists({ applicantUserId: userId }),
    Visit.exists({ tenantUserId: userId }),
    UnitFavorite.exists({ userId }),
    PropertyFavorite.exists({ userId }),
    TeamMembership.exists({ memberUserId: userId }),
    TeamMembership.exists({ ownerId: userId }),
    ManagementAssignment.exists({ principalUserId: userId }),
    ManagerAppointment.exists({ $or: [{ managerUserId: userId }, { ownerId: userId }] }),
    BrokerProfile.exists({ userId }),
    SaleListing.exists({ $or: [{ ownerId: userId }, { "broker.userId": userId }] }),
    Development.exists({ developerId: userId }),
  ]);
  return checks.every((found) => !found);
}

export async function runAccountCleanup(
  now: Date = new Date(),
): Promise<{ reminded: number; removed: number }> {
  await connectToDatabase();
  let reminded = 0;
  let removed = 0;

  const toRemind = (await User.find({
    isVerified: false,
    role: { $in: SELF_SIGNUP_ROLES },
    createdAt: { $lte: new Date(now.getTime() - REMIND_AFTER_DAYS * DAY_MS) },
    cleanupReminderAt: null,
  })
    .select("_id")
    .limit(200)
    .lean()) as Array<{ _id: unknown }>;
  for (const row of toRemind) {
    const id = String(row._id);
    if (!(await holdsNoData(id))) continue;
    const claimed = await User.updateOne(
      { _id: row._id, isVerified: false, cleanupReminderAt: null },
      { $set: { cleanupReminderAt: now } },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) continue;
    const date = new Date(now.getTime() + NOTICE_DAYS * DAY_MS).toISOString().slice(0, 10);
    const body =
      "Your account's email is not confirmed yet. Confirm it before {date}, or the empty account will be removed.";
    await notifyUser(id, {
      type: "account:cleanup",
      title: "Confirm your email",
      body: body.replace("{date}", date),
      localize: (t) => ({ title: t("Confirm your email"), body: t(body, { date }) }),
      data: { eventId: `${id}:cleanup-reminder` },
      link: "/auth",
      channels: ["in-app", "email"],
    });
    reminded += 1;
  }

  const toRemove = (await User.find({
    isVerified: false,
    role: { $in: SELF_SIGNUP_ROLES },
    createdAt: { $lte: new Date(now.getTime() - DELETE_AFTER_DAYS * DAY_MS) },
    cleanupReminderAt: { $ne: null, $lte: new Date(now.getTime() - NOTICE_DAYS * DAY_MS) },
  })
    .select("_id role")
    .limit(200)
    .lean()) as Array<{ _id: unknown; role: string }>;
  for (const row of toRemove) {
    const id = String(row._id);
    // Checked again right before: anything added since keeps the account.
    if (!(await holdsNoData(id))) continue;
    const result = await User.deleteOne({ _id: row._id, isVerified: false });
    if ((result?.deletedCount ?? 0) === 0) continue;
    await Notification.deleteMany({ recipientUserId: id });
    await recordAudit({
      actor: { userId: "system", role: "system" },
      action: "user.removed_unconfirmed",
      entityType: "user",
      entityId: id,
      before: { role: row.role },
    });
    removed += 1;
  }
  return { reminded, removed };
}
