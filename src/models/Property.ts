import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import {
  BLOCK_KINDS,
  DSQ_MODES,
  FLOOR_SPECIALS,
  HOUSE_STYLES,
  KITCHEN_TYPES,
  MAX_BEDS_PER_ROOM,
  NUMBERING_STYLES,
  UNIT_FEATURES,
  UNIT_LAYOUTS,
} from "@/lib/building";
import { CURRENCY_CODES } from "@/lib/currency";
import {
  DEFAULT_PROPERTY_PURPOSE,
  PROPERTY_LIFECYCLE_STATES,
  PROPERTY_PURPOSES,
} from "@/lib/domain-enums";
import { UPPER_FLOOR_MODES } from "@/lib/duplex-layout";
import { DEFAULT_HOME_COUNTRY, HOME_COUNTRY_CODES } from "@/lib/home-countries";
import { softDeletePlugin } from "@/lib/mongoose-soft-delete";
import { checkReasonSchema } from "@/models/ListingCheck";

const floorSchema = new Schema(
  {
    level: { type: Number, required: true },
    label: { type: String, trim: true, default: "" },
    // How many units this floor holds (informational; units are materialized
    // in the separate `Unit` collection).
    unitsPerFloor: { type: Number, min: 0, default: 0 },
    // Optional rent override for every unit on this floor.
    rentOverride: { type: Number, min: 0, default: null },
    // Optional purpose override for every unit on this floor.
    purpose: { type: String, enum: [...PROPERTY_PURPOSES, null], default: null },
    // Duplex override: null/undefined inherits from the block-level setting.
    duplex: { type: Boolean, default: null },
    // Per-unit duplex overrides by position (null = inherit the floor flag).
    unitDuplex: { type: [Boolean], default: [] },
    // How duplexes that start on this floor affect the floor above
    // (keep | consume | full). See lib/duplex-layout.ts.
    upperFloorMode: { type: String, enum: [...UPPER_FLOOR_MODES], default: "keep" },
    // Top level marked Penthouse or Rooftop (null = an ordinary floor).
    special: { type: String, enum: [...FLOOR_SPECIALS, null], default: null },
    // What new units on this floor are (homes), and their size in m².
    unitLayout: { type: String, enum: [...UNIT_LAYOUTS, null], default: null },
    unitArea: { type: Number, min: 0, default: null },
    // Multi-level homes on this floor span 2 floors (duplex) or 3 (triplex).
    spanLevels: { type: Number, enum: [2, 3], default: 2 },
    // Hostel rooms: each room has this many beds, each let as its own unit.
    bedsPerRoom: { type: Number, min: 1, max: MAX_BEDS_PER_ROOM, default: 1 },
    // Servant quarters: none, included with each home, or its own unit per home.
    dsq: { type: String, enum: [...DSQ_MODES], default: "none" },
    // Houses blocks: style and storeys of every house.
    houseStyle: { type: String, enum: [...HOUSE_STYLES, null], default: null },
    houseStoreys: { type: Number, min: 1, max: 3, default: null },
    // The floor's own code in unit names ("S" → S1, SA, S01); empty = the floor's.
    unitCode: { type: String, trim: true, default: "" },
    // Each home's type and features by position (client sketch 2026-12-11).
    unitPlans: {
      type: [
        new Schema(
          {
            layout: { type: String, enum: [...UNIT_LAYOUTS, null], default: null },
            features: { type: [{ type: String, enum: [...UNIT_FEATURES] }], default: [] },
            kitchen: { type: String, enum: [...KITCHEN_TYPES, null], default: null },
            // Common bathrooms and en-suite bedrooms (null = the type's default / none).
            baths: { type: Number, min: 0, max: 20, default: null },
            ensuites: { type: Number, min: 0, max: 20, default: null },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { _id: true },
);

const blockSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    order: { type: Number, default: 0 },
    // Optional rent override for every unit in this block.
    rentOverride: { type: Number, min: 0, default: null },
    // Optional purpose override for every unit in this block.
    purpose: { type: String, enum: [...PROPERTY_PURPOSES, null], default: null },
    // When true, every unit on every floor of this block spans to the floor above (duplex).
    duplex: { type: Boolean, default: false },
    // Unit numbering: letters (1A, GA) or door numbers (101, G01), with a prefix.
    numbering: { type: String, enum: [...NUMBERING_STYLES], default: "letters" },
    // A building (floors) or an estate of houses (each house one unit).
    kind: { type: String, enum: [...BLOCK_KINDS], default: "building" },
    unitPrefix: { type: String, trim: true, default: "" },
    floors: { type: [floorSchema], default: [] },
  },
  { _id: true },
);

const propertySchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    // A key from the platform-wide, admin-managed property taxonomy
    // (`PropertyType`). Not an enum so administrators can add new types.
    type: { type: String, default: "apartment" },
    location: { type: String, required: true, trim: true },
    /** Any country of the phone list (`lib/home-countries`). */
    country: { type: String, enum: [...HOME_COUNTRY_CODES], default: DEFAULT_HOME_COUNTRY },
    /** What the property bills in: its country's currency or USD; older properties are KES (client decision 2026-12-11). */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    price: { type: Number, required: true, min: 0 },
    // Rent for each type of home; a unit takes it after its own, floor and block rent.
    layoutRents: {
      type: [
        new Schema(
          {
            layout: { type: String, enum: [...UNIT_LAYOUTS], required: true },
            rent: { type: Number, min: 0, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    description: { type: String, default: "" },
    images: { type: [String], default: [] },
    amenities: { type: [String], default: [] },
    status: { type: String, enum: ["available", "occupied", "maintenance"], default: "available" },
    ownerId: { type: String, default: "" },
    createdById: { type: String, default: "" },
    beds: { type: Number, required: true, min: 0 },
    baths: { type: Number, required: true, min: 0 },
    area: { type: Number, default: 0 },
    published: { type: Boolean, default: false },
    /**
     * Automatic check before a property shows on Find a Home (client decision
     * 2026-12-03). Turning `published` on runs it: passed → published at once;
     * anything found → `under_review` until the system admin decides.
     * `none` = never checked (published before the check existed).
     */
    listingCheck: {
      status: {
        type: String,
        enum: ["none", "passed", "under_review", "approved", "rejected"],
        default: "none",
      },
      reasons: { type: [checkReasonSchema], default: [] },
      checkedAt: { type: Date, default: null },
      reviewedByUserId: { type: String, default: "" },
      reviewedAt: { type: Date, default: null },
      /** The system admin's reason when rejected or taken down (the owner sees it). */
      note: { type: String, trim: true, maxlength: 1000, default: "" },
      /** Next publish goes to a person (set by a rejection, cleared by an approval). */
      hold: { type: Boolean, default: false },
      /** When its photos were fingerprinted (so other listings can be compared with it). */
      photosIndexedAt: { type: Date, default: null },
    },
    // Weekly visiting hours, East Africa Time (null = Mon–Sat 09:00–17:00).
    visitHours: {
      type: { days: [Number], from: String, to: String },
      default: null,
      _id: false,
    },
    // How tenants are billed here (client decisions 2026-12-03; see lib/property-billing).
    billing: {
      dueDay: { type: Number, min: 1, max: 28, default: 5 },
      prorate: { type: Boolean, default: false },
      depositMonths: { type: Number, min: 0, max: 12, default: 1 },
      noticeDays: { type: Number, min: 0, max: 365, default: 30 },
      rentNoticeDays: { type: Number, min: 0, max: 365, default: 30 },
      lateFee: {
        percent: { type: Number, min: 0, max: 100, default: 0 },
        cap: { type: Number, min: 0, default: 0 },
        afterDays: { type: Number, min: 0, max: 90, default: 7 },
      },
      // INV-4: late fees apply only to invoices falling due after this (set
      // by the server when the owner turns the fee on).
      lateFeeFrom: { type: Date, default: null },
      waterRate: { type: Number, min: 0, default: 0 },
    },
    // Date the property construction / project was completed.
    dateCompleted: { type: Date, default: null },
    // Baseline purpose of the property; can be overridden at block, floor, unit levels.
    purpose: {
      type: String,
      enum: [...PROPERTY_PURPOSES],
      default: DEFAULT_PROPERTY_PURPOSE,
    },
    // Physical hierarchy: Property -> blocks -> floors -> units (units live in
    // the separate `Unit` collection and reference block/floor subdoc ids).
    blocks: { type: [blockSchema], default: [] },
    // Set when the property is soft-deleted (hidden from reads, restorable).
    deletedAt: { type: Date, default: null },
    // Phase 2: property identity and lifecycle fields.
    // Lifecycle state for the physical property record.
    lifecycleState: {
      type: String,
      enum: [...PROPERTY_LIFECYCLE_STATES],
      default: "active",
    },
    // Set to the winning property's id when this record is merged/deduped.
    canonicalId: { type: String, default: "" },
    // Deterministic hash of normalised title + location used for soft duplicate
    // detection. Computed on create/update by `src/lib/property-identity.ts`.
    identityHash: { type: String, default: "" },
  },
  {
    timestamps: true,
  },
);

propertySchema.index({ status: 1, published: 1, createdAt: -1 });
propertySchema.index({ identityHash: 1 }, { sparse: true });
propertySchema.index({ ownerId: 1 });
propertySchema.index({ createdById: 1 });
propertySchema.index({ "listingCheck.status": 1, updatedAt: -1 });
propertySchema.index({ ownerId: 1, status: 1 });
// The nightly photo job: properties whose photos are not fingerprinted yet.
propertySchema.index({ "listingCheck.photosIndexedAt": 1, deletedAt: 1 });
propertySchema.index({ deletedAt: 1, createdAt: -1 });
softDeletePlugin(propertySchema);

export type PropertyDocument = InferSchemaType<typeof propertySchema>;

export const Property =
  mongoose.models.Property || model<PropertyDocument>("Property", propertySchema);
