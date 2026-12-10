import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * Developer sales money (CRM, client approval 2026-12-10). Buyers pay the
 * developer directly; the platform only records it. Each payment is a numbered
 * receipt; corrections are credit or debit notes (credit notes need the
 * developer's approval); a closed period can't be changed. Commission is
 * earned in steps as the buyer pays; a clawback is the developer's choice.
 */

// ------------------------------------------------------------------ receipts and notes

const salesReceiptSchema = new Schema(
  {
    developerId: { type: String, required: true },
    developmentId: { type: String, required: true },
    reservationId: { type: String, required: true },
    clientId: { type: String, default: "" },
    kind: {
      type: String,
      enum: ["receipt", "credit_note", "debit_note", "refund"],
      required: true,
    },
    /** RCT-000123, CRN-000004, DBN-000002, RFD-000001: sequential per developer and kind. */
    number: { type: String, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    /** Receipts: the instalment it was applied to (the first open ones, in order). */
    allocations: {
      type: [{ number: Number, amount: Number, _id: false }],
      default: [],
    },
    method: {
      type: String,
      enum: ["mpesa", "bank", "cheque", "cash", "card", "finance", "other"],
      default: "other",
    },
    reference: { type: String, default: "", trim: true, maxlength: 100 },
    /** The developer's bank or M-Pesa account the money went into. */
    accountId: { type: String, default: "" },
    /** A finance disbursement (bank, SACCO) posted by finance. */
    lender: { type: String, default: "", trim: true, maxlength: 150 },
    paidOn: { type: Date, required: true },
    /** KRA eTIMS number, typed in (decision: field now, link later). */
    etimsNumber: { type: String, default: "", trim: true, maxlength: 60 },
    reason: { type: String, default: "", trim: true, maxlength: 500 },
    approvalId: { type: String, default: "" },
    recordedByUserId: { type: String, required: true },
    voidedAt: { type: Date, default: null },
    voidedByUserId: { type: String, default: "" },
    voidReason: { type: String, default: "", maxlength: 500 },
  },
  { timestamps: true },
);
salesReceiptSchema.index({ developerId: 1, kind: 1, number: 1 }, { unique: true });
salesReceiptSchema.index({ reservationId: 1, paidOn: 1 });
salesReceiptSchema.index({ developerId: 1, paidOn: -1 });
salesReceiptSchema.index({ developerId: 1, accountId: 1, paidOn: -1 });
// The same M-Pesa or bank reference is recorded once per developer.
salesReceiptSchema.index(
  { developerId: 1, method: 1, reference: 1 },
  {
    unique: true,
    partialFilterExpression: { kind: "receipt", reference: { $type: "string", $gt: "" } },
  },
);

export const SalesReceipt =
  mongoose.models.SalesReceipt ||
  model<InferSchemaType<typeof salesReceiptSchema>>("SalesReceipt", salesReceiptSchema);

/** Sequential numbers (receipts, notes, offer letters) per developer. */
const salesCounterSchema = new Schema({
  developerId: { type: String, required: true },
  key: { type: String, required: true },
  value: { type: Number, default: 0 },
});
salesCounterSchema.index({ developerId: 1, key: 1 }, { unique: true });

export const SalesCounter =
  mongoose.models.SalesCounter ||
  model<InferSchemaType<typeof salesCounterSchema>>("SalesCounter", salesCounterSchema);

// ------------------------------------------------------------------ accounts and books

const salesAccountSchema = new Schema(
  {
    developerId: { type: String, required: true },
    kind: { type: String, enum: ["bank", "mpesa", "cash"], required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    /** Account number, paybill or till (shown on statements). */
    number: { type: String, default: "", trim: true, maxlength: 60 },
    bankName: { type: String, default: "", trim: true, maxlength: 120 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
salesAccountSchema.index({ developerId: 1, active: 1 });

export const SalesAccount =
  mongoose.models.SalesAccount ||
  model<InferSchemaType<typeof salesAccountSchema>>("SalesAccount", salesAccountSchema);

/** One per developer: the receipting close and the lead share-out pointer. */
const developerBooksSchema = new Schema(
  {
    developerId: { type: String, required: true },
    /** Receipts dated on or before this day can't be added, changed or voided. */
    closedThrough: { type: Date, default: null },
    closes: {
      type: [
        {
          through: { type: Date, required: true },
          byUserId: { type: String, required: true },
          at: { type: Date, required: true },
          _id: false,
        },
      ],
      default: [],
    },
    /** Round-robin: the last sales agent a lead went to. */
    lastAssignedUserId: { type: String, default: "" },
    /** Office rooms for meetings and the lobby. */
    rooms: { type: [String], default: [] },
    /** The office QR code's secret part (check-in and lead capture). */
    officeCode: { type: String, default: "" },
  },
  { timestamps: true },
);
developerBooksSchema.index({ developerId: 1 }, { unique: true });
developerBooksSchema.index({ officeCode: 1 }, { sparse: true });

export const DeveloperBooks =
  mongoose.models.DeveloperBooks ||
  model<InferSchemaType<typeof developerBooksSchema>>("DeveloperBooks", developerBooksSchema);

// ------------------------------------------------------------------ commission

/**
 * Ledger of a person's commission on development sales:
 * earned (a step reached), advance (paid ahead, deducted later), payout
 * (paid, approved by the developer), clawback (reclaimed after a cancellation
 * or default, when the developer chooses). Balance = earned − advance −
 * payout − clawback.
 */
const salesCommissionSchema = new Schema(
  {
    developerId: { type: String, required: true },
    developmentId: { type: String, default: "" },
    reservationId: { type: String, default: "" },
    userId: { type: String, required: true },
    party: { type: String, enum: ["staff", "broker"], required: true },
    type: { type: String, enum: ["earned", "advance", "payout", "clawback"], required: true },
    amount: { type: Number, required: true, min: 0 },
    /** For earned rows: the step index, so each step is earned once. */
    step: { type: Number, default: -1 },
    note: { type: String, default: "", trim: true, maxlength: 500 },
    approvalId: { type: String, default: "" },
    byUserId: { type: String, default: "" },
  },
  { timestamps: true },
);
salesCommissionSchema.index({ developerId: 1, userId: 1, createdAt: -1 });
salesCommissionSchema.index({ reservationId: 1, userId: 1 });
salesCommissionSchema.index(
  { reservationId: 1, userId: 1, step: 1 },
  { unique: true, partialFilterExpression: { type: "earned" } },
);

export const SalesCommission =
  mongoose.models.SalesCommission ||
  model<InferSchemaType<typeof salesCommissionSchema>>("SalesCommission", salesCommissionSchema);
