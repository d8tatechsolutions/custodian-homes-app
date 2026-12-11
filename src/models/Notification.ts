import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

export const NOTIFICATION_TYPES = [
  "invoice:paid",
  "invoice:overdue",
  "lease:expiring",
  "complaint:created",
  "complaint:status-changed",
  "chat:reply",
  "chat:request",
  "chat:request-decided",
  "announcement",
  "move-request:created",
  "move-request:decided",
  "unit:available",
  // Tasks & Maintenance
  "task:assigned",
  "task:reminder",
  "task:cost-approval",
  "task:cost-decided",
  "task:update",
  // Brokers & marketplace
  "broker:bid",
  "broker:listing",
  "listing:flagged",
  "sale:listing",
  "property:listing",
  "sale:enquiry",
  "sale:broker",
  "sale:commission",
  // Team requests
  "team:request",
  "team:request-decided",
  "team:membership-ended",
  // Tenancy invitations to members
  "tenancy:request",
  "tenancy:request-decided",
  // Property managers
  "manager:appointment",
  "manager:appointment-decided",
  "manager:appointment-ended",
  "manager:remittance",
  "manager:statement",
  // Account verification
  "account:verification",
  "invoice:payment-review",
  "invoice:late-fee",
  "invoice:reminder",
  "invoice:overdue-summary",
  "invoice:issued",
  "invoice:receipt",
  "invoice:charge-dispute",
  "broker:commission",
  "account:cleanup",
  "application:moving-in",
  "application:decided",
  "deposit:deductions",
  "lease:rent-change",
  "lease:renewal",
  // Developers
  "development:reservation",
  "development:update",
  "development:broker",
  "development:handover",
  "development:instalment",
  // Developer sales system (CRM, decision 2026-12-10)
  "crm:approval",
  "crm:lead",
  "crm:hold",
  "crm:booking",
  "crm:meeting",
  "crm:lobby",
  "crm:task",
  "crm:payment",
  "crm:commission",
  "crm:document",
  "crm:handover",
  "crm:defect",
  "identity:check",
  "security:alert",
  "property:claim-decided",
  "property:claim-submitted",
  // Visits
  "visit:booked",
  "visit:cancelled",
  "visit:reminder",
  "visit:reserved",
  "visit:outcome",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_CHANNELS = ["in-app", "email"] as const;

export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export interface INotification {
  recipientUserId: string;
  recipientRole?: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  link: string;
  channels: NotificationChannel[];
  readAt?: Date;
  emailSentAt?: Date;
  dedupeKey: string;
}

const notificationSchema = new Schema<INotification>(
  {
    recipientUserId: { type: String, required: true },
    recipientRole: { type: String },
    type: { type: String, enum: [...NOTIFICATION_TYPES], required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    data: { type: Schema.Types.Mixed, default: {} },
    link: { type: String, default: "" },
    channels: { type: [String], enum: [...NOTIFICATION_CHANNELS], default: ["in-app"] },
    readAt: { type: Date },
    emailSentAt: { type: Date },
    dedupeKey: { type: String, default: "" },
  },
  {
    timestamps: true,
  },
);

const retentionDays = Number(process.env.NOTIFICATION_RETENTION_DAYS ?? 90);
notificationSchema.index({ recipientUserId: 1, createdAt: -1 });
notificationSchema.index({ recipientUserId: 1, readAt: 1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: retentionDays * 24 * 60 * 60 });
// One row per recipient per event; empty dedupeKeys (no event id) never collide.
notificationSchema.index(
  { recipientUserId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $ne: "" } } },
);

export type NotificationDocument = InferSchemaType<INotification>;

/**
 * Copies a notification doc, normalizing `readAt`/`emailSentAt` to ISO strings
 * (null when unset) and defaulting `data`/`link`/`channels` for docs created
 * before those defaults existed.
 */
export function serializeNotification<
  T extends {
    data?: unknown;
    link?: string;
    channels?: NotificationChannel[];
    readAt?: Date;
    emailSentAt?: Date;
  },
>(doc: T) {
  return {
    ...doc,
    data: doc.data ?? {},
    link: doc.link ?? "",
    channels: doc.channels ?? ["in-app"],
    readAt: doc.readAt ? new Date(doc.readAt).toISOString() : null,
    emailSentAt: doc.emailSentAt ? new Date(doc.emailSentAt).toISOString() : null,
  };
}

export const Notification =
  mongoose.models.Notification || model<INotification>("Notification", notificationSchema);
