import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { CURRENCY_CODES } from "@/lib/currency";
import { DEFAULT_HOME_COUNTRY, HOME_COUNTRY_CODES } from "@/lib/home-countries";
import { checkReasonSchema } from "@/models/ListingCheck";

export const BROKER_LISTING_STATUSES = [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "expired",
  "withdrawn",
] as const;
export type BrokerListingStatus = (typeof BROKER_LISTING_STATUSES)[number];

/** Approved listings stay live this long and can be renewed (client decision). */
export const BROKER_LISTING_LIFETIME_DAYS = 60;
export const MIN_BROKER_LISTING_PHOTOS = 3;

const photoSchema = new Schema(
  {
    url: { type: String, required: true, trim: true },
    key: { type: String, trim: true, default: "" },
  },
  { _id: true },
);

/**
 * A property a broker markets that is NOT managed on the platform (client
 * decision 2026-11-26). Rent or sale. Publishing runs the automatic listing
 * check (`lib/listing-check`, client decision 2026-12-03): nothing found → live
 * at once; anything found → the system admin decides. The admin can take a
 * live listing down.
 *
 * Fraud evidence (owner mandate, owner contact, exact location) is visible to
 * the broker and the system-admin only — never on the public marketplace.
 */
const brokerListingSchema = new Schema(
  {
    brokerUserId: { type: String, required: true, trim: true },
    purpose: { type: String, enum: ["rent", "sale"], required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 5000, default: "" },
    propertyType: { type: String, trim: true, maxlength: 60, default: "" },
    /** Any country of the phone list (`lib/home-countries`). */
    country: { type: String, enum: [...HOME_COUNTRY_CODES], default: DEFAULT_HOME_COUNTRY },
    /** Public, coarse location. */
    county: { type: String, trim: true, maxlength: 80, required: true },
    area: { type: String, trim: true, maxlength: 120, required: true },
    /** KES. Monthly rent for rentals, asking price for sales. */
    /** Currency of the amounts (client decision 2026-12-11); records made before it are KES. */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    price: { type: Number, required: true, min: 1 },
    serviceCharge: { type: Number, min: 0, default: 0 },
    depositMonths: { type: Number, min: 0, max: 24, default: 0 },
    bedrooms: { type: Number, min: 0, max: 100, default: 0 },
    bathrooms: { type: Number, min: 0, max: 100, default: 0 },
    sizeSqm: { type: Number, min: 0, default: 0 },
    amenities: { type: [String], default: [] },
    photos: { type: [photoSchema], default: [] },
    // ── Private (broker + system-admin only) ──
    exactLocation: {
      address: { type: String, trim: true, maxlength: 300, default: "" },
      latitude: { type: Number, min: -90, max: 90, default: null },
      longitude: { type: Number, min: -180, max: 180, default: null },
    },
    mandateDocument: {
      url: { type: String, trim: true, default: "" },
      key: { type: String, trim: true, default: "" },
      name: { type: String, trim: true, default: "" },
    },
    ownerContact: {
      name: { type: String, trim: true, maxlength: 120, default: "" },
      phone: { type: String, trim: true, maxlength: 32, default: "" },
    },
    // ── Review ──
    status: { type: String, enum: [...BROKER_LISTING_STATUSES], default: "draft" },
    submittedAt: { type: Date, default: null },
    reviewedByUserId: { type: String, default: "" },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, trim: true, maxlength: 1000, default: "" },
    approvedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    renewals: { type: Number, min: 0, default: 0 },
    /** Open duplicate-photo flags found at submission (shown to the reviewer). */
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
  },
  { timestamps: true },
);

brokerListingSchema.index({ brokerUserId: 1, status: 1, updatedAt: -1 });
brokerListingSchema.index({ status: 1, expiresAt: 1 });
brokerListingSchema.index({ status: 1, purpose: 1, county: 1 });

export type BrokerListingDocument = InferSchemaType<typeof brokerListingSchema>;

export const BrokerListing =
  mongoose.models.BrokerListing ||
  model<BrokerListingDocument>("BrokerListing", brokerListingSchema);
