import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * Identity checks with Didit (client decision 2026-12-10): ID document,
 * passive liveness and face match, across the platform: developers, owners,
 * property managers, brokers and buyers (tenants when an owner asks).
 *
 * We keep the result only (verified, date, document type, last 4 digits),
 * never the photos; Didit holds them for the period the client chooses.
 * Off until the client's Didit keys are set (`DIDIT_API_KEY`,
 * `DIDIT_WORKFLOW_ID`, `DIDIT_WEBHOOK_SECRET`).
 */
const identityCheckSchema = new Schema(
  {
    /** The account being checked (empty for a buyer without an account). */
    userId: { type: String, default: "" },
    /** A developer's client file, when a buyer is checked at booking. */
    clientId: { type: String, default: "" },
    /** Who asked for the check (the person, or the developer for a buyer). */
    requestedByUserId: { type: String, required: true },
    purpose: {
      type: String,
      enum: ["account", "broker", "buyer", "tenant"],
      default: "account",
    },
    provider: { type: String, enum: ["didit"], default: "didit" },
    /** Didit's session id; the webhook finds the check by it. */
    sessionId: { type: String, required: true },
    /** The page the person opens to take the photos and selfie. */
    url: { type: String, default: "" },
    status: {
      type: String,
      enum: ["started", "in_review", "verified", "failed", "expired", "abandoned"],
      default: "started",
    },
    /** Didit's decision words, shown to the person when a check fails. */
    reasons: { type: [String], default: [] },
    documentType: { type: String, default: "", maxlength: 40 },
    /** Where the check was started from (the connection's country): a warning sign only. */
    startedFrom: { type: String, default: "", maxlength: 2 },
    documentCountry: { type: String, default: "", maxlength: 3 },
    last4: { type: String, default: "", maxlength: 4 },
    /** Hash of the document number, to spot one document used on two accounts. */
    documentHash: { type: String, default: "" },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
identityCheckSchema.index({ sessionId: 1 }, { unique: true });
identityCheckSchema.index({ userId: 1, createdAt: -1 });
identityCheckSchema.index({ clientId: 1, createdAt: -1 });
identityCheckSchema.index({ documentHash: 1 }, { sparse: true });
// The review queue.
identityCheckSchema.index({ status: 1, updatedAt: 1 });

export const IdentityCheck =
  mongoose.models.IdentityCheck ||
  model<InferSchemaType<typeof identityCheckSchema>>("IdentityCheck", identityCheckSchema);
