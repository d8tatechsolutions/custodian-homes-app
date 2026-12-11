import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

export const SALE_REQUEST_STATUSES = [
  "pending",
  "countered",
  "accepted",
  "rejected",
  "withdrawn",
  "expired",
] as const;
export type SaleRequestStatus = (typeof SALE_REQUEST_STATUSES)[number];
export const OPEN_SALE_REQUEST_STATUSES: readonly SaleRequestStatus[] = ["pending", "countered"];

/** Unanswered requests lapse this many days after the last offer (as rental bids). */
export const SALE_REQUEST_LIFETIME_DAYS = 14;

const offerSchema = new Schema(
  {
    by: { type: String, enum: ["broker", "owner"], required: true },
    byUserId: { type: String, required: true },
    /** Percentage of the final sale price, in basis points (300 = 3%). */
    rateBps: { type: Number, min: 1, max: 10000, required: true },
    message: { type: String, trim: true, maxlength: 1000, default: "" },
    at: { type: Date, default: () => new Date() },
  },
  { _id: false },
);

/**
 * A broker asking to help sell an owner's sale listing, with the commission
 * they propose (percentage of the final sale price). The owner accepts,
 * rejects or counters; the broker accepts or declines a counter. One broker
 * per sale listing: accepting fills `SaleListing.broker` only if it is empty.
 */
const saleBrokerRequestSchema = new Schema(
  {
    saleListingId: { type: String, required: true, trim: true },
    ownerId: { type: String, required: true, trim: true },
    brokerUserId: { type: String, required: true, trim: true },
    offers: { type: [offerSchema], default: [] },
    status: { type: String, enum: [...SALE_REQUEST_STATUSES], default: "pending" },
    decidedByUserId: { type: String, default: "" },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, trim: true, maxlength: 1000, default: "" },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

// One open request per broker per sale listing.
saleBrokerRequestSchema.index(
  { brokerUserId: 1, saleListingId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ["pending", "countered"] } } },
);
saleBrokerRequestSchema.index({ ownerId: 1, status: 1 });
saleBrokerRequestSchema.index({ saleListingId: 1, status: 1 });
saleBrokerRequestSchema.index({ status: 1, expiresAt: 1 });
saleBrokerRequestSchema.index({ brokerUserId: 1, updatedAt: -1 });

export type SaleBrokerRequestDocument = InferSchemaType<typeof saleBrokerRequestSchema>;

export const SaleBrokerRequest =
  mongoose.models.SaleBrokerRequest ||
  model<SaleBrokerRequestDocument>("SaleBrokerRequest", saleBrokerRequestSchema);
