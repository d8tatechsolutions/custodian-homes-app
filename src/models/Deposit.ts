import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { CURRENCY_CODES } from "@/lib/currency";

/**
 * A tenant's deposit (client decisions DEP-1..DEP-3, 2026-12-03).
 *
 * billed: on the move-in invoice, not paid yet. held: paid; kept until the
 * tenancy ends. proposed: the owner or manager listed deductions at move-out;
 * the tenant has 7 days to dispute. disputed: the tenant disputed; the owner or
 * manager decides. settled: deductions final and the rest refunded (or kept to
 * cover debt). Nothing is paid through the platform; these are the records.
 */
export const DEPOSIT_STATUSES = ["billed", "held", "proposed", "disputed", "settled"] as const;
export type DepositStatus = (typeof DEPOSIT_STATUSES)[number];

export const DEDUCTION_KINDS = ["damage", "unpaid_rent", "cleaning", "other"] as const;

const deductionSchema = new Schema(
  {
    kind: { type: String, enum: [...DEDUCTION_KINDS], required: true },
    amount: { type: Number, required: true, min: 0.01 },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    photos: { type: [String], default: [] },
  },
  { _id: false },
);

const depositSchema = new Schema(
  {
    tenantId: { type: String, required: true },
    propertyId: { type: String, required: true },
    unitId: { type: String, default: "" },
    ownerId: { type: String, required: true },
    leaseId: { type: String, default: "" },
    applicationId: { type: String, default: "" },
    /** The move-in invoice it was billed on; empty for one recorded by hand. */
    invoiceId: { type: String, default: "" },
    /** Currency of the amounts (client decision 2026-12-11); records made before it are KES. */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    amount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, min: 0, default: 0 },
    paidAt: { type: Date, default: null },
    status: { type: String, enum: [...DEPOSIT_STATUSES], default: "billed" },
    deductions: { type: [deductionSchema], default: [] },
    proposedAt: { type: Date, default: null },
    proposedByUserId: { type: String, default: "" },
    disputeUntil: { type: Date, default: null },
    disputeReason: { type: String, default: "", trim: true, maxlength: 1000 },
    disputedAt: { type: Date, default: null },
    /** Unpaid rent taken from the deposit when the tenancy ended (DEP-3). */
    debtCovered: { type: Number, min: 0, default: 0 },
    refundedAmount: { type: Number, min: 0, default: 0 },
    refundMethod: { type: String, default: "", maxlength: 30 },
    refundReference: { type: String, default: "", trim: true, maxlength: 100 },
    settledAt: { type: Date, default: null },
    settledByUserId: { type: String, default: "" },
    recordedByUserId: { type: String, default: "" },
  },
  { timestamps: true },
);

depositSchema.index({ tenantId: 1, createdAt: -1 });
depositSchema.index({ propertyId: 1, status: 1 });
depositSchema.index({ status: 1, disputeUntil: 1 });
// One deposit per move-in invoice.
depositSchema.index(
  { invoiceId: 1 },
  { unique: true, partialFilterExpression: { invoiceId: { $gt: "" } } },
);

export type DepositDocument = InferSchemaType<typeof depositSchema>;

export const Deposit = mongoose.models.Deposit || model<DepositDocument>("Deposit", depositSchema);
