import { BRAND, getAppUrl } from "@/lib/brand";
import {
  createComplaintStatusContent,
  createInvoicePaidContent,
  createLeaseExpiryContent,
  createOverdueContent,
  isEmailConfigured,
  sanitizeHeader,
  sendNotificationEmail,
} from "@/lib/email";
import { formatKES, formatPeriod } from "@/lib/format";
import { type RecipientPreferences, wantsEmail, wantsSms } from "@/lib/notification-preferences";
import { isSmsConfigured, sendSms, smsText } from "@/lib/sms";
import { Invoice } from "@/models/Invoice";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import {
  Notification,
  type NotificationChannel,
  type NotificationType,
} from "@/models/Notification";
import { Property } from "@/models/Property";
import { Tenant } from "@/models/Tenant";
import { UnitFavorite } from "@/models/UnitFavorite";
import { User } from "@/models/User";

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

const DAY_IN_MS = 86_400_000;

/**
 * Extracts the first event id from notification `data`; the dedupe key is the
 * event id namespaced by type, so `invoice:paid` and `invoice:overdue` for the
 * same invoice never collide. An explicit `eventId` wins, letting orchestrators
 * key re-usable events per transition (e.g. each complaint status, each move
 * request decision).
 */
function resolveDedupeKey(type: NotificationType, data: Record<string, unknown>): string {
  const eventId =
    data.eventId ??
    data.invoiceId ??
    data.leaseId ??
    data.complaintId ??
    data.moveRequestId ??
    data.announcementId ??
    data.messageId ??
    data.threadId ??
    data.chatRequestId ??
    "";
  return eventId === "" ? "" : `${type}:${String(eventId)}`;
}

export interface NotifyEmailInput {
  subjectPrefix: string;
  content: string;
  text: string;
  linkUrl: string;
  to?: string;
}

export interface NotifyUserInput {
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  link?: string;
  channels?: NotificationChannel[];
  email?: NotifyEmailInput;
}

/**
 * Best-effort fan-out to one recipient: persists the in-app row (dedupe key
 * suppresses re-fires), then attempts email when requested and permitted.
 * Never throws — callers may `await` it without disturbing the request path.
 */
export async function notifyUser(userId: string, input: NotifyUserInput): Promise<boolean> {
  try {
    const data = input.data ?? {};
    const channels = input.channels ?? ["in-app"];
    const dedupeKey = resolveDedupeKey(input.type, data);

    let recipient: (RecipientPreferences & { email?: string; phone?: string }) | null = null;
    try {
      recipient = await User.findById(userId)
        .select(
          "role email phone settings.emailNotifications settings.smsNotifications settings.moderationReminders",
        )
        .lean();
    } catch (_error) {
      console.warn(`[notifications] user lookup failed userId=${userId}`);
    }

    let created: { _id: unknown } | null = null;
    try {
      created = await Notification.create({
        recipientUserId: userId,
        recipientRole: recipient?.role,
        type: input.type,
        title: input.title,
        body: input.body,
        data,
        link: input.link ?? "",
        channels,
        dedupeKey,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        console.warn(
          `[notifications] dedupe skipped userId=${userId} type=${input.type} dedupeKey=${dedupeKey}`,
        );
        return true;
      }
      throw error;
    }

    // Urgent events also go out by text, when SMS is set up and wanted.
    if (isSmsConfigured() && recipient?.phone && wantsSms(recipient, input.type)) {
      await sendSms(recipient.phone, smsText(input.title, input.body));
    }

    if (
      channels.includes("email") &&
      input.email &&
      isEmailConfigured() &&
      wantsEmail(recipient, input.type)
    ) {
      const to = input.email.to ?? recipient?.email;
      if (!to) {
        console.warn(`[notifications] no recipient email for userId=${userId}; email skipped`);
      } else {
        const sent = await sendNotificationEmail({ ...input.email, to });
        if (sent) {
          await Notification.updateOne(
            { _id: created?._id, emailSentAt: null },
            { $set: { emailSentAt: new Date() } },
          );
        }
      }
    }
    return true;
  } catch (_error) {
    console.warn(`[notifications] notifyUser failed userId=${userId} type=${input.type}`);
    return false;
  }
}

/** Missing `settings.emailNotifications` (legacy users) defaults to enabled. */
export async function wantsEmailNotifications(userId: string): Promise<boolean> {
  try {
    const user = await User.findById(userId).select("settings.emailNotifications").lean();
    return user?.settings?.emailNotifications ?? true;
  } catch (_error) {
    return true;
  }
}

async function resolveTenantUserId(tenantId: string): Promise<string> {
  if (!tenantId) return "";
  try {
    const tenant = await Tenant.findById(tenantId).select("userId").lean();
    return tenant?.userId ?? "";
  } catch (_error) {
    console.warn(`[notifications] tenant lookup failed tenantId=${tenantId}`);
    return "";
  }
}

async function resolveCaretakerIds(propertyId: string): Promise<string[]> {
  if (!propertyId) return [];
  try {
    const assignments = await ManagementAssignment.find({
      propertyId,
      accessRole: "caretaker",
      status: "active",
    })
      .select("principalUserId")
      .lean();
    return [...new Set(assignments.map((a) => String(a.principalUserId)))];
  } catch (_error) {
    console.warn(`[notifications] property lookup failed propertyId=${propertyId}`);
    return [];
  }
}

/** Custodians are owner-scoped delegates; a failed lookup must not fail the event. */
async function resolveCustodianIds(ownerId: string): Promise<string[]> {
  if (!ownerId) return [];
  try {
    const properties = await Property.find({ ownerId }).select("_id").lean();
    const propertyIds = properties.map((p) => String(p._id));
    if (propertyIds.length === 0) return [];
    const assignments = await ManagementAssignment.find({
      propertyId: { $in: propertyIds },
      accessRole: "custodian",
      status: "active",
    })
      .select("principalUserId")
      .lean();
    return [...new Set(assignments.map((a) => String(a.principalUserId)))];
  } catch (_error) {
    console.warn(`[notifications] custodian lookup failed ownerId=${ownerId}`);
    return [];
  }
}

export interface StaffRecipient {
  userId: string;
  role: "owner" | "caretaker" | "custodian";
}

/**
 * Resolves the staff who should hear about portfolio events: the owner, the
 * owner's custodians, and the caretakers of one property (or of the whole
 * portfolio when `propertyId` is omitted). `caretakerIds` may be passed by
 * callers that already loaded the property to avoid a second read.
 */
export async function resolveStaffRecipients(scope: {
  ownerId: string;
  propertyId?: string;
  caretakerIds?: string[];
}): Promise<StaffRecipient[]> {
  const recipients: StaffRecipient[] = [];
  if (!scope.ownerId) return recipients;
  recipients.push({ userId: scope.ownerId, role: "owner" });

  const custodianIds = await resolveCustodianIds(scope.ownerId);
  for (const custodianId of custodianIds) {
    recipients.push({ userId: custodianId, role: "custodian" });
  }

  let caretakerIds: string[] = [];
  if (scope.caretakerIds) {
    caretakerIds = scope.caretakerIds;
  } else {
    try {
      if (scope.propertyId) {
        caretakerIds = await resolveCaretakerIds(scope.propertyId);
      } else {
        const properties = await Property.find({ ownerId: scope.ownerId }).select("_id").lean();
        const perProperty = await Promise.all(
          properties.map((property) => resolveCaretakerIds(String(property._id))),
        );
        caretakerIds = [...new Set(perProperty.flat())];
      }
    } catch (_error) {
      console.warn(`[notifications] caretaker lookup failed ownerId=${scope.ownerId}`);
    }
  }
  for (const caretakerId of caretakerIds) {
    if (caretakerId) recipients.push({ userId: caretakerId, role: "caretaker" });
  }

  const seen = new Set<string>();
  return recipients.filter((recipient) => {
    if (!recipient.userId || seen.has(recipient.userId)) return false;
    seen.add(recipient.userId);
    return true;
  });
}

/** Server-composed role-aware deep link for a notification recipient. */
function communicationLink(role: string | undefined): string {
  if (role === "caretaker" || role === "custodian") {
    return `/dashboard/${role}/communications`;
  }
  // `owner` is the retained display label for the landlord side; that account
  // is an admin now and reads announcements under /dashboard/admin.
  if (role === "owner" || role === "admin") return "/dashboard/admin/communications";
  if (role === "system-admin") return "/dashboard/system-admin";
  // Tenants read announcements/messages under their Messages tab; unknown or
  // missing roles fall back to the historical tenant link.
  return "/dashboard/tenant/messages";
}

/**
 * Dashboard root for a notification recipient. Legacy `owner` recipients are
 * admins now, so links must never point at the retired /dashboard/owner tree.
 */
function dashboardBase(role: string | undefined): string {
  if (role === "owner") return "/dashboard/admin";
  return role ? `/dashboard/${role}` : "/dashboard/tenant";
}

/** One batched role lookup so per-recipient links stay server-composed. */
async function recipientRoles(userIds: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return new Map();
  try {
    const users = await User.find({ _id: { $in: unique } })
      .select("role")
      .lean();
    return new Map(users.map((user) => [String(user._id), String(user.role ?? "")]));
  } catch (_error) {
    console.warn("[notifications] recipient role lookup failed");
    return new Map();
  }
}

export interface AnnouncementRecipientScope {
  ownerId: string;
  propertyId: string;
  audience: string;
  authorId: string;
}

/**
 * Resolves who an announcement reaches, mirroring the audience/scoping of the
 * announcements GET filter: audience-gated tenants (property-scoped or the
 * owner's whole portfolio) and/or staff (owner, custodians, caretakers). The
 * author is never their own recipient.
 */
export async function resolveAnnouncementRecipients(
  announcement: AnnouncementRecipientScope,
): Promise<string[]> {
  try {
    const recipients: string[] = [];
    const reachesStaff = announcement.audience === "all" || announcement.audience === "staff";
    const reachesTenants = announcement.audience === "all" || announcement.audience === "tenants";

    if (reachesStaff) {
      const staff = await resolveStaffRecipients({
        ownerId: announcement.ownerId,
        propertyId: announcement.propertyId || undefined,
      });
      recipients.push(...staff.map((recipient) => recipient.userId));
    }

    if (reachesTenants) {
      const filter: Record<string, unknown> = {
        ownerId: announcement.ownerId,
        deletedAt: null,
        userId: { $ne: "" },
      };
      if (announcement.propertyId) filter.propertyId = announcement.propertyId;
      const tenants = await Tenant.find(filter).select("userId").lean();
      for (const tenant of tenants) {
        if (tenant.userId) recipients.push(tenant.userId);
      }
    }

    const authorId = announcement.authorId;
    const unique = new Set(recipients.filter((userId) => userId && userId !== authorId));
    return [...unique];
  } catch (_error) {
    console.warn("[notifications] resolveAnnouncementRecipients failed");
    return [];
  }
}

export interface InvoiceLike {
  _id: unknown;
  invoiceNumber?: string;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  period?: string;
  amountDue?: number;
  amountPaid?: number;
}

export async function notifyInvoicePaid(invoice: InvoiceLike): Promise<boolean> {
  try {
    const invoiceId = String(invoice._id);
    const invoiceNumber = invoice.invoiceNumber ?? "";
    const period = invoice.period ?? "";
    const amountDue = invoice.amountDue ?? 0;
    const amountPaid = Math.min(amountDue, invoice.amountPaid ?? amountDue);
    const periodLabel = formatPeriod(period);
    const amount = formatKES(amountPaid);
    const data = { invoiceId, period, amountDue, amountPaid };
    const base = getAppUrl();

    let ok = true;

    const tenantUserId = await resolveTenantUserId(invoice.tenantId);
    if (tenantUserId) {
      ok =
        (await notifyUser(tenantUserId, {
          type: "invoice:paid",
          title: "Payment received",
          body: `Payment of ${amount} for ${periodLabel} received. Thank you!`,
          data,
          link: "/dashboard/tenant/payments",
          channels: ["in-app", "email"],
          email: {
            subjectPrefix: `Invoice ${invoiceNumber} paid - ${BRAND.name}`,
            content: createInvoicePaidContent({ invoiceNumber, period, amountDue, amountPaid }),
            text:
              `Hi there,\n\nWe're confirming receipt of your payment of ${amount} for ${periodLabel}.\n\n` +
              `Invoice ${invoiceNumber} · ${amount} · ${periodLabel}\n\n` +
              `View your invoice: ${base}/dashboard/tenant/payments`,
            linkUrl: `${base}/dashboard/tenant/payments`,
          },
        })) && ok;
    }

    ok =
      (await notifyUser(invoice.ownerId, {
        type: "invoice:paid",
        title: "Payment received",
        body: `A payment of ${amount} was recorded for invoice ${invoiceNumber} (${periodLabel})`,
        data,
        link: "/dashboard/admin/accounting",
        channels: ["in-app"],
      })) && ok;

    const caretakerIds = await resolveCaretakerIds(invoice.propertyId);
    for (const caretakerId of caretakerIds) {
      ok =
        (await notifyUser(caretakerId, {
          type: "invoice:paid",
          title: "Payment received",
          body: `A payment of ${amount} was recorded for invoice ${invoiceNumber} (${periodLabel})`,
          data,
          link: "/dashboard/caretaker/accounting",
          channels: ["in-app"],
        })) && ok;
    }

    const custodianIds = await resolveCustodianIds(invoice.ownerId);
    for (const custodianId of custodianIds) {
      ok =
        (await notifyUser(custodianId, {
          type: "invoice:paid",
          title: "Payment received",
          body: `A payment of ${amount} was recorded for invoice ${invoiceNumber} (${periodLabel})`,
          data,
          link: "/dashboard/custodian/accounting",
          channels: ["in-app"],
        })) && ok;
    }

    return ok;
  } catch (_error) {
    console.warn("[notifications] notifyInvoicePaid failed");
    return false;
  }
}

export async function notifyInvoiceOverdue(invoice: InvoiceLike): Promise<boolean> {
  try {
    const invoiceId = String(invoice._id);
    const invoiceNumber = invoice.invoiceNumber ?? "";
    const period = invoice.period ?? "";
    const amountDue = invoice.amountDue ?? 0;
    const periodLabel = formatPeriod(period);
    const amount = formatKES(amountDue);
    const data = { invoiceId, period, amountDue };
    const base = getAppUrl();

    let ok = true;
    const staffTitle = "Invoice overdue";
    const staffBody = `Invoice ${invoiceNumber} (${periodLabel}) is overdue for ${amount}`;

    const tenantUserId = await resolveTenantUserId(invoice.tenantId);
    if (tenantUserId) {
      ok =
        (await notifyUser(tenantUserId, {
          type: "invoice:overdue",
          title: "Invoice overdue",
          body: `Your invoice for ${periodLabel} (${amount}) is overdue.`,
          data,
          link: "/dashboard/tenant/payments",
          channels: ["in-app", "email"],
          email: {
            subjectPrefix: `Invoice ${invoiceNumber} overdue - ${BRAND.name}`,
            content: createOverdueContent({ invoiceNumber, period, amountDue }),
            text:
              `Hi there,\n\nYour invoice ${invoiceNumber} for ${periodLabel} (${amount}) is now overdue.\n\n` +
              `Please arrange payment as soon as possible to keep your account in good standing.\n\n` +
              `Pay now: ${base}/dashboard/tenant/payments`,
            linkUrl: `${base}/dashboard/tenant/payments`,
          },
        })) && ok;
    }

    ok =
      (await notifyUser(invoice.ownerId, {
        type: "invoice:overdue",
        title: staffTitle,
        body: staffBody,
        data,
        link: "/dashboard/admin/accounting",
        channels: ["in-app"],
      })) && ok;

    const caretakerIds = await resolveCaretakerIds(invoice.propertyId);
    for (const caretakerId of caretakerIds) {
      ok =
        (await notifyUser(caretakerId, {
          type: "invoice:overdue",
          title: staffTitle,
          body: staffBody,
          data,
          link: "/dashboard/caretaker/accounting",
          channels: ["in-app"],
        })) && ok;
    }

    const custodianIds = await resolveCustodianIds(invoice.ownerId);
    for (const custodianId of custodianIds) {
      ok =
        (await notifyUser(custodianId, {
          type: "invoice:overdue",
          title: staffTitle,
          body: staffBody,
          data,
          link: "/dashboard/custodian/accounting",
          channels: ["in-app"],
        })) && ok;
    }

    return ok;
  } catch (_error) {
    console.warn("[notifications] notifyInvoiceOverdue failed");
    return false;
  }
}

/**
 * Catch-up sweep for overdue invoices, fired lazily from `status=overdue`
 * list reads. `scope` limits the sweep to the actor's set (owner ids, tenant
 * ids, assigned properties) and is spread over the base filter.
 */
export async function notifyOverdueInvoices(
  now: Date = new Date(),
  scope: Record<string, unknown> = {},
): Promise<boolean> {
  try {
    const invoices = await Invoice.find({
      status: { $in: ["pending", "new"] },
      dueDate: { $lt: now },
      ...scope,
    })
      .sort({ dueDate: 1 })
      .limit(200)
      .lean();
    let ok = true;
    for (const invoice of invoices) {
      ok = (await notifyInvoiceOverdue(invoice)) && ok;
    }
    return ok;
  } catch (_error) {
    console.warn("[notifications] notifyOverdueInvoices failed");
    return false;
  }
}

export interface LeaseLike {
  _id: unknown;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  rentAmount?: number;
  endDate?: Date | null;
}

export async function notifyLeaseExpiry(lease: LeaseLike, daysUntil: number): Promise<boolean> {
  try {
    const data = { leaseId: String(lease._id), propertyId: lease.propertyId };
    const base = getAppUrl();
    const unit = daysUntil === 1 ? "day" : "days";
    const title = "Lease expiring soon";
    const tenantBody = `Your lease ends in ${daysUntil} ${unit}.`;
    const staffBody = `A lease ends in ${daysUntil} ${unit}.`;
    const when = lease.endDate
      ? new Date(lease.endDate).toLocaleDateString(undefined, {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : "soon";
    const rent = lease.rentAmount != null ? ` (${formatKES(lease.rentAmount)}/month)` : "";

    let ok = true;

    const tenantUserId = await resolveTenantUserId(lease.tenantId);
    if (tenantUserId) {
      ok =
        (await notifyUser(tenantUserId, {
          type: "lease:expiring",
          title,
          body: tenantBody,
          data,
          link: "/dashboard/tenant/payments",
          channels: ["in-app", "email"],
          email: {
            subjectPrefix: `Lease expiring soon - ${BRAND.name}`,
            content: createLeaseExpiryContent({
              daysUntil,
              endDate: lease.endDate ?? undefined,
              rentAmount: lease.rentAmount,
            }),
            text:
              `Hi there,\n\nYour lease ends in ${daysUntil} ${unit} (${when})${rent}. Let us know if you'd like to renew.\n\n` +
              `View your lease details: ${base}/dashboard/tenant/payments`,
            linkUrl: `${base}/dashboard/tenant/payments`,
          },
        })) && ok;
    }

    ok =
      (await notifyUser(lease.ownerId, {
        type: "lease:expiring",
        title,
        body: staffBody,
        data,
        link: "/dashboard/admin/accounting",
        channels: ["in-app", "email"],
        email: {
          subjectPrefix: `Lease expiring soon - ${BRAND.name}`,
          content: createLeaseExpiryContent({
            daysUntil,
            endDate: lease.endDate ?? undefined,
            rentAmount: lease.rentAmount,
          }),
          text:
            `Hi there,\n\nA lease ends in ${daysUntil} ${unit} (${when})${rent}. Let us know if you'd like to renew.\n\n` +
            `View your leases: ${base}/dashboard/admin/accounting`,
          linkUrl: `${base}/dashboard/admin/accounting`,
        },
      })) && ok;

    const caretakerIds = await resolveCaretakerIds(lease.propertyId);
    for (const caretakerId of caretakerIds) {
      ok =
        (await notifyUser(caretakerId, {
          type: "lease:expiring",
          title,
          body: staffBody,
          data,
          link: "/dashboard/caretaker/accounting",
          channels: ["in-app"],
        })) && ok;
    }

    const custodianIds = await resolveCustodianIds(lease.ownerId);
    for (const custodianId of custodianIds) {
      ok =
        (await notifyUser(custodianId, {
          type: "lease:expiring",
          title,
          body: staffBody,
          data,
          link: "/dashboard/custodian/accounting",
          channels: ["in-app"],
        })) && ok;
    }

    return ok;
  } catch (_error) {
    console.warn("[notifications] notifyLeaseExpiry failed");
    return false;
  }
}

export interface ComplaintLike {
  _id: unknown;
  tenantId: string;
  propertyId: string;
  subject: string;
  status?: string;
  priority?: string;
}

export async function notifyComplaintCreated(complaint: ComplaintLike): Promise<boolean> {
  try {
    const data = { complaintId: String(complaint._id), propertyId: complaint.propertyId };
    const title = "New complaint";
    const body = `New ${complaint.priority ?? "medium"} priority complaint: ${complaint.subject}`;

    let property: { ownerId?: string } | null = null;
    try {
      property = await Property.findById(complaint.propertyId).select("ownerId").lean();
    } catch (_error) {
      console.warn(`[notifications] property lookup failed propertyId=${complaint.propertyId}`);
    }
    if (!property?.ownerId) return false;

    const recipients = await resolveStaffRecipients({
      ownerId: property.ownerId,
      propertyId: complaint.propertyId,
    });

    let ok = true;
    for (const recipient of recipients) {
      ok =
        (await notifyUser(recipient.userId, {
          type: "complaint:created",
          title,
          body,
          data,
          link: communicationLink(recipient.role),
          channels: ["in-app"],
        })) && ok;
    }

    return ok;
  } catch (_error) {
    console.warn("[notifications] notifyComplaintCreated failed");
    return false;
  }
}

export async function notifyComplaintStatusChange(complaint: ComplaintLike): Promise<boolean> {
  try {
    const complaintId = String(complaint._id);
    const status = complaint.status ?? "updated";
    // Keyed per status so open → in-progress → resolved notifies each step
    // exactly once instead of only the first transition.
    const data = { complaintId, status, eventId: `${complaintId}:${status}` };
    const subject = complaint.subject;

    const tenantUserId = await resolveTenantUserId(complaint.tenantId);
    if (!tenantUserId) return true;

    return notifyUser(tenantUserId, {
      type: "complaint:status-changed",
      title: "Complaint update",
      body: `Your complaint "${subject}" is now ${status}.`,
      data,
      link: "/dashboard/tenant/home",
      channels: ["in-app", "email"],
      email: {
        subjectPrefix: `Complaint "${sanitizeHeader(subject)}" ${status} - ${BRAND.name}`,
        content: createComplaintStatusContent({ subject, status }),
        text:
          `Hi there,\n\nYour complaint "${subject}" is now ${status}.\n\n` +
          `View complaint: ${getAppUrl()}/dashboard/tenant/home`,
        linkUrl: `${getAppUrl()}/dashboard/tenant/home`,
      },
    });
  } catch (_error) {
    console.warn("[notifications] notifyComplaintStatusChange failed");
    return false;
  }
}

export interface MessageLike {
  _id: unknown;
  threadId: string;
  senderUserId: string;
  text: string;
}

export async function notifyMessageReply(
  message: MessageLike,
  recipientUserId: string,
  link = "/dashboard/tenant/messages",
): Promise<boolean> {
  try {
    if (!recipientUserId || recipientUserId === message.senderUserId) return true;
    return notifyUser(recipientUserId, {
      type: "chat:reply",
      title: "New message",
      body: message.text,
      data: { messageId: String(message._id), threadId: message.threadId },
      link,
      channels: ["in-app"],
    });
  } catch (_error) {
    console.warn("[notifications] notifyMessageReply failed");
    return false;
  }
}

export interface ChatRequestLike {
  _id: unknown;
  requesterId: string;
  recipientId: string;
  propertyId?: string;
  status?: string;
  decidedById?: string;
}

/** The recipient learns a cross-property conversation is awaiting approval. */
export async function notifyChatRequest(
  request: ChatRequestLike,
  recipientUserId: string,
  link = "/dashboard/tenant/messages",
): Promise<boolean> {
  try {
    if (!recipientUserId || recipientUserId === request.requesterId) return true;
    const chatRequestId = String(request._id);
    return notifyUser(recipientUserId, {
      type: "chat:request",
      title: "New message request",
      body: "Someone would like to start a conversation with you. Review and approve to enable messaging.",
      // Keyed per request and status so a re-opened request notifies again.
      data: { chatRequestId, status: "pending", eventId: `${chatRequestId}:pending` },
      link,
      channels: ["in-app"],
    });
  } catch (_error) {
    console.warn("[notifications] notifyChatRequest failed");
    return false;
  }
}

/** The requester learns the outcome — never the decider themselves. */
export async function notifyChatRequestDecided(
  request: ChatRequestLike,
  requesterUserId: string,
  approved: boolean,
  link = "/dashboard/tenant/messages",
): Promise<boolean> {
  try {
    if (!requesterUserId || requesterUserId === (request.decidedById ?? "")) return true;
    const chatRequestId = String(request._id);
    const status = approved ? "approved" : "declined";
    return notifyUser(requesterUserId, {
      type: "chat:request-decided",
      title: approved ? "Message request approved" : "Message request declined",
      body: approved
        ? "Your message request was approved. You can now send messages."
        : "Your message request was declined.",
      data: { chatRequestId, status, eventId: `${chatRequestId}:${status}` },
      link,
      channels: ["in-app"],
    });
  } catch (_error) {
    console.warn("[notifications] notifyChatRequestDecided failed");
    return false;
  }
}

export interface AnnouncementLike {
  _id: unknown;
  title: string;
  body: string;
}

export async function notifyAnnouncement(
  announcement: AnnouncementLike,
  recipientUserIds: string[],
): Promise<boolean> {
  try {
    const data = { announcementId: String(announcement._id) };
    const roles = await recipientRoles(recipientUserIds);
    let ok = true;
    for (const userId of recipientUserIds) {
      ok =
        (await notifyUser(userId, {
          type: "announcement",
          title: announcement.title,
          body: announcement.body,
          data,
          link: communicationLink(roles.get(userId)),
          channels: ["in-app"],
        })) && ok;
    }
    return ok;
  } catch (_error) {
    console.warn("[notifications] notifyAnnouncement failed");
    return false;
  }
}

export interface MoveRequestLike {
  _id: unknown;
  type: string;
  ownerId: string;
  propertyId: string;
  requestedById: string;
  requestedByRole: string;
  requestedFor?: string;
  status?: string;
  decidedById?: string;
  decisionNote?: string;
}

function moveTypeLabel(type: string): string {
  return type === "move-in" ? "move-in" : "move-out";
}

/** Staff (owner + custodians + property caretakers) learn about new requests. */
export async function notifyMoveRequestCreated(request: MoveRequestLike): Promise<boolean> {
  try {
    const moveRequestId = String(request._id);
    const data = { moveRequestId, propertyId: request.propertyId };
    const typeLabel = moveTypeLabel(request.type);
    const title = `New ${typeLabel} request`;
    const body = request.requestedFor
      ? `A ${typeLabel} request is awaiting review (requested for ${request.requestedFor}).`
      : `A ${typeLabel} request is awaiting review.`;

    const recipients = await resolveStaffRecipients({
      ownerId: request.ownerId,
      propertyId: request.propertyId,
    });

    let ok = true;
    for (const recipient of recipients) {
      if (recipient.userId === request.requestedById) continue;
      ok =
        (await notifyUser(recipient.userId, {
          type: "move-request:created",
          title,
          body,
          data,
          link: `${dashboardBase(recipient.role)}/move-requests`,
          channels: ["in-app"],
        })) && ok;
    }
    return ok;
  } catch (_error) {
    console.warn("[notifications] notifyMoveRequestCreated failed");
    return false;
  }
}

/** The requester learns the outcome — never the decider themselves. */
export async function notifyMoveRequestDecided(request: MoveRequestLike): Promise<boolean> {
  try {
    const recipientUserId = request.requestedById;
    if (!recipientUserId || recipientUserId === (request.decidedById ?? "")) return true;

    const moveRequestId = String(request._id);
    const status = request.status ?? "updated";
    const typeLabel = moveTypeLabel(request.type);
    const role = request.requestedByRole;
    const link =
      role === "caretaker" || role === "custodian"
        ? `/dashboard/${role}/move-requests`
        : role === "tenant"
          ? "/dashboard/tenant/requests"
          : "/dashboard/system-admin";
    const decisionNote = (request.decisionNote ?? "").trim();
    const body = decisionNote
      ? `Your ${typeLabel} request was ${status}. ${decisionNote}`
      : `Your ${typeLabel} request was ${status}.`;

    return notifyUser(recipientUserId, {
      type: "move-request:decided",
      title: `Move request ${status}`,
      body,
      // Keyed per status so a re-decision to a different status notifies again.
      data: { moveRequestId, status, eventId: `${moveRequestId}:${status}` },
      link,
      channels: ["in-app"],
    });
  } catch (_error) {
    console.warn("[notifications] notifyMoveRequestDecided failed");
    return false;
  }
}

export interface UnitAvailabilityLike {
  _id: unknown;
  propertyId: string;
  name: string;
  blockName?: string;
  status?: string;
  statusChangedAt?: Date | null;
}

/**
 * Notifies everyone who favourited a unit that it is now available. Best-effort
 * like the other notifiers; keyed by the unit's status transition so a retried
 * or duplicate write cannot fire the same availability event twice.
 */
export async function notifyUnitAvailable(
  unit: UnitAvailabilityLike,
  propertyTitle?: string,
): Promise<boolean> {
  try {
    if (unit.status !== "available") return true;

    const favourites = await UnitFavorite.find({ unitId: String(unit._id) })
      .select("userId")
      .lean();
    if (favourites.length === 0) return true;

    let title = propertyTitle ?? "";
    if (!title) {
      try {
        const property = await Property.findById(unit.propertyId).select("title published").lean();
        if (!property?.published) return true;
        title = property.title ?? "";
      } catch (_error) {
        console.warn(`[notifications] property lookup failed propertyId=${unit.propertyId}`);
        return true;
      }
    }
    if (!title) return true;

    const unitId = String(unit._id);
    const eventId = `${unitId}:available:${(unit.statusChangedAt ?? new Date()).toISOString()}`;
    const unitLabel = unit.blockName
      ? `Unit ${unit.name} (Block ${unit.blockName})`
      : `Unit ${unit.name}`;
    const data = {
      unitId,
      propertyId: unit.propertyId,
      status: "available",
      eventId,
    };

    let ok = true;
    for (const favourite of favourites) {
      if (!favourite.userId) continue;
      ok =
        (await notifyUser(favourite.userId, {
          type: "unit:available",
          title: "Unit is now available",
          body: `${unitLabel} at ${title} is now available.`,
          data,
          link: `/properties/${unit.propertyId}`,
          channels: ["in-app"],
        })) && ok;
    }
    return ok;
  } catch (_error) {
    console.warn("[notifications] notifyUnitAvailable failed");
    return false;
  }
}

export { DAY_IN_MS };
