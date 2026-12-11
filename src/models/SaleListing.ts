import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { CURRENCY_CODES } from "@/lib/currency";
import { DEFAULT_HOME_COUNTRY, HOME_COUNTRY_CODES } from "@/lib/home-countries";
import { checkReasonSchema } from "@/models/ListingCheck";

export const SALE_LISTING_STATUSES = [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "expired",
  "withdrawn",
  "sold",
] as const;
export type SaleListingStatus = (typeof SALE_LISTING_STATUSES)[number];

/** Statuses that still hold the home: one of these per property or unit at a time. */
export const OPEN_SALE_STATUSES: readonly SaleListingStatus[] = [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "expired",
];

/** Approved sale listings stay live this long and can be renewed (as broker listings). */
export const SALE_LISTING_LIFETIME_DAYS = 60;
export const MIN_SALE_LISTING_PHOTOS = 3;

const photoSchema = new Schema(
  {
    url: { type: String, required: true, trim: true },
    key: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

/**
 * An owner selling a property (whole) or one unit they own on the platform
 * (client decision 2026-12-02: the Marketplace is for buying). Publishing
 * runs the automatic listing check (`lib/listing-check`, 2026-12-03): nothing
 * found → live at once; anything found → the system admin decides. Selling
 * changes nothing on the rental side: tenants, leases and rent carry on.
 *
 * One broker at a time may help sell it (`broker`), on a percentage of the
 * final sale price. The sale happens off the platform: the owner marks it
 * sold, and if the broker's client bought it a SaleCommission is recorded.
 */
const saleListingSchema = new Schema(
  {
    ownerId: { type: String, required: true, trim: true },
    propertyId: { type: String, required: true, trim: true },
    /** Empty = the whole property. */
    unitId: { type: String, trim: true, default: "" },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 5000, default: "" },
    propertyType: { type: String, trim: true, maxlength: 60, default: "" },
    /** Any country of the phone list (`lib/home-countries`). */
    country: { type: String, enum: [...HOME_COUNTRY_CODES], default: DEFAULT_HOME_COUNTRY },
    county: { type: String, trim: true, maxlength: 80, required: true },
    area: { type: String, trim: true, maxlength: 120, required: true },
    /** Asking price in KES. */
    /** Currency of the amounts (client decision 2026-12-11); records made before it are KES. */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    price: { type: Number, required: true, min: 1 },
    bedrooms: { type: Number, min: 0, max: 1000, default: 0 },
    bathrooms: { type: Number, min: 0, max: 1000, default: 0 },
    sizeSqm: { type: Number, min: 0, default: 0 },
    amenities: { type: [String], default: [] },
    photos: { type: [photoSchema], default: [] },
    // ── Review ──
    status: { type: String, enum: [...SALE_LISTING_STATUSES], default: "draft" },
    submittedAt: { type: Date, default: null },
    reviewedByUserId: { type: String, default: "" },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, trim: true, maxlength: 1000, default: "" },
    approvedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    renewals: { type: Number, min: 0, default: 0 },
    duplicateFlags: { type: Number, min: 0, default: 0 },
    // ── Automatic check (client decision 2026-12-03) ──
    /** What the last automatic check found (empty when it passed). */
    checkReasons: { type: [checkReasonSchema], default: [] },
    checkedAt: { type: Date, default: null },
    /**
     * Set when the system admin rejected it or took it down: its next
     * submission goes to a person, not straight live. Cleared on approval.
     */
    reviewHold: { type: Boolean, default: false },
    // ── The one broker helping to sell it ──
    broker: {
      userId: { type: String, trim: true, default: "" },
      rateBps: { type: Number, min: 0, max: 10000, default: 0 },
      shareCode: { type: String, trim: true, default: "" },
      requestId: { type: String, trim: true, default: "" },
      approvedAt: { type: Date, default: null },
    },
    // ── Sold (off the platform) ──
    sold: {
      at: { type: Date, default: null },
      finalPrice: { type: Number, min: 0, default: 0 },
      viaBroker: { type: Boolean, default: false },
      brokerUserId: { type: String, trim: true, default: "" },
    },
  },
  { timestamps: true },
);

saleListingSchema.index({ ownerId: 1, status: 1, updatedAt: -1 });
saleListingSchema.index({ status: 1, expiresAt: 1 });
saleListingSchema.index({ status: 1, county: 1, price: 1 });
saleListingSchema.index({ "broker.userId": 1, status: 1 });
// One open sale listing per home (a property as a whole, or one unit).
saleListingSchema.index(
  { propertyId: 1, unitId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: [...OPEN_SALE_STATUSES] } } },
);
saleListingSchema.index(
  { "broker.shareCode": 1 },
  { unique: true, partialFilterExpression: { "broker.shareCode": { $gt: "" } } },
);

export type SaleListingDocument = InferSchemaType<typeof saleListingSchema>;

export const SaleListing =
  mongoose.models.SaleListing || model<SaleListingDocument>("SaleListing", saleListingSchema);
