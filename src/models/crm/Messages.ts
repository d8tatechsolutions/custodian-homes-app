import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * Bulk email and SMS (CRM, client approval 2026-12-10): templates, a send
 * queue worked by the daily job in small batches, and the do-not-contact list.
 * Every message carries an opt-out; only people who agreed to marketing get
 * marketing messages (Data Protection Act; decision: consent at capture).
 */

const messageTemplateSchema = new Schema(
  {
    developerId: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    channel: { type: String, enum: ["email", "sms"], required: true },
    subject: { type: String, default: "", trim: true, maxlength: 200 },
    /** Text with {name}, {project} placeholders. */
    body: { type: String, required: true, trim: true, maxlength: 5000 },
  },
  { timestamps: true },
);
messageTemplateSchema.index({ developerId: 1, name: 1 });

export const MessageTemplate =
  mongoose.models.MessageTemplate ||
  model<InferSchemaType<typeof messageTemplateSchema>>("MessageTemplate", messageTemplateSchema);

const recipientSchema = new Schema(
  {
    leadId: { type: String, default: "" },
    clientId: { type: String, default: "" },
    name: { type: String, default: "", maxlength: 150 },
    to: { type: String, required: true, maxlength: 254 },
    status: { type: String, enum: ["queued", "sent", "failed", "skipped"], default: "queued" },
    error: { type: String, default: "", maxlength: 200 },
    sentAt: { type: Date, default: null },
  },
  { _id: false },
);

const bulkMessageSchema = new Schema(
  {
    developerId: { type: String, required: true },
    channel: { type: String, enum: ["email", "sms"], required: true },
    /** marketing needs consent; service (statements, site changes) goes to buyers. */
    purpose: { type: String, enum: ["marketing", "service"], default: "marketing" },
    subject: { type: String, default: "", trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    audience: { type: Schema.Types.Mixed, default: {} },
    recipients: { type: [recipientSchema], default: [] },
    status: {
      type: String,
      enum: ["queued", "sending", "done", "cancelled"],
      default: "queued",
    },
    /** A send worker claims the message before working on it. */
    claimedAt: { type: Date, default: null },
    createdByUserId: { type: String, required: true },
    doneAt: { type: Date, default: null },
  },
  { timestamps: true },
);
bulkMessageSchema.index({ status: 1, createdAt: 1 });
bulkMessageSchema.index({ developerId: 1, createdAt: -1 });

export const BulkMessage =
  mongoose.models.BulkMessage ||
  model<InferSchemaType<typeof bulkMessageSchema>>("BulkMessage", bulkMessageSchema);

/** Do-not-contact list: an email or phone that opted out of a developer's marketing. */
const contactOptOutSchema = new Schema(
  {
    developerId: { type: String, required: true },
    contact: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    channel: { type: String, enum: ["email", "sms"], required: true },
    reason: { type: String, default: "", maxlength: 200 },
  },
  { timestamps: true },
);
contactOptOutSchema.index({ developerId: 1, contact: 1, channel: 1 }, { unique: true });

export const ContactOptOut =
  mongoose.models.ContactOptOut ||
  model<InferSchemaType<typeof contactOptOutSchema>>("ContactOptOut", contactOptOutSchema);

/** One-off service emails (payment reminders to buyers without accounts): sent once per key. */
const messageLogSchema = new Schema(
  {
    developerId: { type: String, required: true },
    key: { type: String, required: true, maxlength: 200 },
    to: { type: String, required: true, maxlength: 254 },
    sent: { type: Boolean, default: false },
  },
  { timestamps: true },
);
messageLogSchema.index({ key: 1 }, { unique: true });

export const MessageLog =
  mongoose.models.MessageLog ||
  model<InferSchemaType<typeof messageLogSchema>>("MessageLog", messageLogSchema);
