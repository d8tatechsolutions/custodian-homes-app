import { becomeTenant } from "@/lib/account-role";
import { getAppUrl } from "@/lib/brand";
import { escapeHtml } from "@/lib/email";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { linkTenantRecords } from "@/lib/tenant-account";
import { Property } from "@/models/Property";
import { TenancyRequest } from "@/models/TenancyRequest";
import { Tenant } from "@/models/Tenant";
import { User } from "@/models/User";

/**
 * Tenancy invitations to members (client decision 2026-12-03): an owner's side
 * adds a tenant whose email or phone belongs to a member account. The member
 * gets a request; nothing is linked until they accept. Accepting links the
 * tenant record to the account (moving the unit over) and makes them a tenant.
 */

export class TenancyRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "TenancyRequestError";
  }
}

const MEMBER_PATH = "/dashboard/member";

function isDuplicateKey(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { code?: number }).code === 11000);
}

async function propertyTitle(propertyId: string): Promise<string> {
  const row = (await Property.findById(propertyId).select("title").lean()) as {
    title?: string;
  } | null;
  return row?.title?.trim() || "a home";
}

/** Sends (or keeps) the open invitation for a tenant record. Idempotent. */
export async function sendTenancyRequest(input: {
  tenantId: string;
  propertyId: string;
  ownerId: string;
  memberUserId: string;
  invitedByUserId: string;
}): Promise<{ id: string; alreadyPending: boolean }> {
  await connectToDatabase();
  const open = (await TenancyRequest.findOne({ tenantId: input.tenantId, status: "pending" })
    .select("_id memberUserId")
    .lean()) as { _id: unknown; memberUserId: string } | null;
  if (open) {
    if (open.memberUserId === input.memberUserId) {
      return { id: String(open._id), alreadyPending: true };
    }
    // The contact changed: the older invitation no longer applies.
    await TenancyRequest.updateOne(
      { _id: open._id, status: "pending" },
      { $set: { status: "cancelled", respondedAt: new Date() } },
    );
  }

  let created: { _id: unknown };
  try {
    created = await TenancyRequest.create({ ...input, status: "pending" });
  } catch (error) {
    if (isDuplicateKey(error)) {
      const again = (await TenancyRequest.findOne({ tenantId: input.tenantId, status: "pending" })
        .select("_id")
        .lean()) as { _id: unknown } | null;
      if (again) return { id: String(again._id), alreadyPending: true };
    }
    throw error;
  }

  const id = String(created._id);
  const home = await propertyTitle(input.propertyId);
  await notifyUser(input.memberUserId, {
    type: "tenancy:request",
    title: "Tenancy invitation",
    body: `You were added as the tenant of ${home}. Accept or decline from your dashboard.`,
    data: { eventId: `${id}:pending`, tenancyRequestId: id },
    link: MEMBER_PATH,
    channels: ["in-app", "email"],
    email: {
      subjectPrefix: "You have a tenancy invitation",
      content: `
        <p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">Hi there,</p>
        <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">You were added as the tenant of <strong>${escapeHtml(home)}</strong>. Nothing changes on your account until you accept.</p>
        <p style="text-align: center; margin: 32px 0;"><a href="{{APP_URL}}" style="font-weight: 600;">Review the invitation</a></p>
      `,
      text: `You were added as the tenant of ${home}. Review it at ${getAppUrl()}${MEMBER_PATH}`,
      linkUrl: `${getAppUrl()}${MEMBER_PATH}`,
    },
    localize: (t) => ({
      title: t("Tenancy invitation"),
      body: t("You were added as the tenant of {home}. Accept or decline from your dashboard.", {
        home,
      }),
      email: {
        subjectPrefix: t("You have a tenancy invitation"),
        content: `
        <p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">${escapeHtml(t("Hi there,"))}</p>
        <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${t("You were added as the tenant of {home}. Nothing changes on your account until you accept.", { home: `<strong>${escapeHtml(home)}</strong>` })}</p>
        <p style="text-align: center; margin: 32px 0;"><a href="{{APP_URL}}" style="font-weight: 600;">${escapeHtml(t("Review the invitation"))}</a></p>
      `,
        text: `${t("You were added as the tenant of {home}. Nothing changes on your account until you accept.", { home })} ${t("Review the invitation")}: ${getAppUrl()}${MEMBER_PATH}`,
      },
    }),
  });
  return { id, alreadyPending: false };
}

export interface ReceivedTenancyRequest {
  id: string;
  propertyId: string;
  propertyTitle: string;
  createdAt: string | null;
}

/** Open invitations for a member, newest first. */
export async function receivedTenancyRequests(
  memberUserId: string,
): Promise<ReceivedTenancyRequest[]> {
  await connectToDatabase();
  const rows = (await TenancyRequest.find({ memberUserId, status: "pending" })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean()) as { _id: unknown; propertyId: string; createdAt?: Date }[];
  const properties = (await Property.find({ _id: { $in: rows.map((r) => r.propertyId) } })
    .select("title")
    .lean()) as { _id: unknown; title?: string }[];
  const titles = new Map(properties.map((p) => [String(p._id), p.title?.trim() || ""]));
  return rows.map((row) => ({
    id: String(row._id),
    propertyId: row.propertyId,
    propertyTitle: titles.get(row.propertyId) || "",
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
  }));
}

async function loadPending(id: string, memberUserId: string) {
  const row = (await TenancyRequest.findOne({
    _id: id,
    memberUserId,
    status: "pending",
  }).lean()) as {
    _id: unknown;
    tenantId: string;
    propertyId: string;
    invitedByUserId: string;
    ownerId: string;
  } | null;
  if (!row) throw new TenancyRequestError("This invitation is no longer open.", 404);
  return row;
}

async function notifyAnswer(
  row: { _id: unknown; propertyId: string; invitedByUserId: string; ownerId: string },
  accepted: boolean,
  memberName: string,
) {
  const id = String(row._id);
  const home = await propertyTitle(row.propertyId);
  for (const recipient of new Set([row.ownerId, row.invitedByUserId].filter(Boolean))) {
    await notifyUser(recipient, {
      type: "tenancy:request-decided",
      title: accepted ? "Tenancy invitation accepted" : "Tenancy invitation declined",
      body: accepted
        ? `${memberName} accepted and is now the tenant of ${home}.`
        : `${memberName} declined the tenancy of ${home}.`,
      localize: (t) => ({
        title: t(accepted ? "Tenancy invitation accepted" : "Tenancy invitation declined"),
        body: t(
          accepted
            ? "{name} accepted and is now the tenant of {home}."
            : "{name} declined the tenancy of {home}.",
          { name: memberName, home },
        ),
      }),
      data: { eventId: `${id}:${accepted ? "accepted" : "declined"}`, tenancyRequestId: id },
      channels: ["in-app"],
    });
  }
}

/** The member accepts: link the record, make them a tenant. */
export async function acceptTenancyRequest(id: string, memberUserId: string): Promise<void> {
  await connectToDatabase();
  const row = await loadPending(id, memberUserId);
  const member = (await User.findById(memberUserId).select("name role isActive").lean()) as {
    name?: string;
    role?: string;
    isActive?: boolean;
  } | null;
  if (!member?.isActive || (member.role !== "member" && member.role !== "tenant")) {
    throw new TenancyRequestError("This invitation is no longer open.", 404);
  }
  const tenant = (await Tenant.findOne({ _id: row.tenantId, deletedAt: null })
    .select("userId")
    .lean()) as { userId?: string } | null;
  if (!tenant || (tenant.userId && tenant.userId !== memberUserId)) {
    await TenancyRequest.updateOne(
      { _id: row._id, status: "pending" },
      { $set: { status: "cancelled", respondedAt: new Date() } },
    );
    throw new TenancyRequestError("This invitation is no longer open.", 404);
  }

  const claimed = await TenancyRequest.updateOne(
    { _id: row._id, status: "pending" },
    { $set: { status: "accepted", respondedAt: new Date() } },
  );
  if (claimed.modifiedCount === 0) {
    throw new TenancyRequestError("This invitation is no longer open.", 404);
  }
  await linkTenantRecords({ _id: row.tenantId }, memberUserId);
  await becomeTenant(memberUserId);
  await notifyAnswer(row, true, member.name?.trim() || "The tenant");
}

export async function declineTenancyRequest(id: string, memberUserId: string): Promise<void> {
  await connectToDatabase();
  const row = await loadPending(id, memberUserId);
  const result = await TenancyRequest.updateOne(
    { _id: row._id, status: "pending" },
    { $set: { status: "declined", respondedAt: new Date() } },
  );
  if (result.modifiedCount === 0) {
    throw new TenancyRequestError("This invitation is no longer open.", 404);
  }
  const member = (await User.findById(memberUserId).select("name").lean()) as {
    name?: string;
  } | null;
  await notifyAnswer(row, false, member?.name?.trim() || "The invited person");
}
