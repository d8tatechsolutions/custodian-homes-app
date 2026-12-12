import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import {
  HOUSE_STYLES,
  KITCHEN_TYPES,
  MAX_UNIT_PHOTOS,
  UNIT_FEATURES,
  UNIT_LAYOUTS,
} from "@/lib/building";
import { PROPERTY_PURPOSES, UNIT_STATUSES } from "@/lib/domain-enums";
import { softDeletePlugin } from "@/lib/mongoose-soft-delete";

export type { PropertyPurpose, UnitStatus } from "@/lib/domain-enums";
export { PROPERTY_PURPOSES, UNIT_STATUSES };

const unitSchema = new Schema(
  {
    propertyId: { type: String, required: true },
    ownerId: { type: String, required: true },
    blockId: { type: String, required: true },
    blockName: { type: String, required: true, trim: true },
    floorId: { type: String, required: true },
    floorLevel: { type: Number, required: true },
    floorLabel: { type: String, trim: true, default: "" },
    // Unit name: floor digit + letter, e.g. "3A", "GA". Unique within a block.
    name: { type: String, required: true, trim: true },
    letter: { type: String, trim: true, default: "" },
    // Number of floors this unit spans (1 = normal, 2 = duplex).
    spanFloors: { type: Number, min: 1, max: 3, default: 1 },
    // Every floor above its own that a duplex/triplex reaches (secondaryFloorId is the first).
    spanFloorIds: { type: [String], default: [] },
    // ID of the secondary floor (empty if single-floor). Only set for duplex units.
    secondaryFloorId: { type: String, default: "" },
    // Level of the secondary floor (0 if single-floor). Only set for duplex units.
    secondaryFloorLevel: { type: Number, default: 0 },
    status: { type: String, enum: [...UNIT_STATUSES], default: "available" },
    // Timestamp of the last status transition; used to key availability
    // notifications so each transition notifies favourites exactly once.
    statusChangedAt: { type: Date, default: null },
    // Optional purpose override; falls back to floor/block/property purpose.
    purpose: { type: String, enum: [...PROPERTY_PURPOSES, null], default: null },
    // Optional rent override; falls back to floor/block/property rent.
    rent: { type: Number, min: 0, default: null },
    // Service charge per period (major units, KES), used by the caretaker for
    // water, garbage collection, minor repairs, etc.
    serviceCharge: { type: Number, min: 0, default: 0 },
    // When true, the collected rent already includes the service charge and
    // managers split it into rent + service fee by the share percentages below.
    rentIncludesServiceCharge: { type: Boolean, default: false },
    // Share of the collected amount that is rent (→ owner). Only meaningful
    // when rentIncludesServiceCharge is true.
    rentSharePercent: { type: Number, min: 0, max: 100, default: 100 },
    // Share of the collected amount that is the service fee (→ caretaker).
    serviceChargeSharePercent: { type: Number, min: 0, max: 100, default: 0 },
    // Bedsitter, studio, 1–4 bedroom (homes); null for shops, offices, store rooms.
    layout: { type: String, enum: [...UNIT_LAYOUTS, null], default: null },
    // The home comes with a servant quarter (rented together).
    hasDsq: { type: Boolean, default: false },
    // A servant quarter let on its own: the letter of the home it belongs to.
    dsqOf: { type: String, default: "" },
    // Houses: style and storeys.
    houseStyle: { type: String, enum: [...HOUSE_STYLES, null], default: null },
    storeys: { type: Number, min: 1, max: 3, default: null },
    // Open or closed kitchen (null = not said; client request 2026-12-12).
    kitchen: { type: String, enum: [...KITCHEN_TYPES, null], default: null },
    // Bedrooms with a bathroom inside (master en-suite = 1), counted in `baths`
    // (client 2026-12-12).
    ensuites: { type: Number, min: 0, max: 20, default: 0 },
    // Balcony, bathtub… (client sketch 2026-12-11).
    features: { type: [{ type: String, enum: [...UNIT_FEATURES] }], default: [] },
    // The home's own photos (upload host only, lib/upload-rules); the property's show otherwise.
    photos: {
      type: [String],
      default: [],
      validate: {
        validator: (v: string[]) => v.length <= MAX_UNIT_PHOTOS,
        message: `Up to ${MAX_UNIT_PHOTOS} photos`,
      },
    },
    beds: { type: Number, min: 0, default: 0 },
    baths: { type: Number, min: 0, default: 0 },
    area: { type: Number, min: 0, default: 0 },
    // Current occupants (tenant ids); empty when vacant. A tenant may hold
    // multiple units, so this is an array rather than a single id.
    tenantId: { type: [String], default: [] },
    // Reserved after a successful visit: off the market for this tenant until
    // reservedUntil (7 days, then it returns by itself; staff can release or extend).
    reservedForUserId: { type: String, default: "" },
    reservedUntil: { type: Date, default: null },
    reservedVisitId: { type: String, default: "" },
    // Set when the unit is soft-deleted (hidden from reads, restorable).
    deletedAt: { type: Date, default: null },
    // Phase 2: billing pointer (model-only; billing behavior wired in Phase 3).
    // References a future `BillingAccount` document for this unit's payee.
    billingAccountId: { type: String, default: "" },
  },
  {
    timestamps: true,
  },
);

// When rent already includes the service charge, the rent and service-fee
// shares must sum to 100 so the collected amount can be split exactly.
unitSchema.pre("validate", function validateServiceChargeShares() {
  const unit = this as {
    rentIncludesServiceCharge?: boolean;
    rentSharePercent?: number;
    serviceChargeSharePercent?: number;
  };
  if (!unit.rentIncludesServiceCharge) return;
  const total = (unit.rentSharePercent ?? 0) + (unit.serviceChargeSharePercent ?? 0);
  if (total !== 100) {
    this.invalidate(
      "rentSharePercent",
      "rentSharePercent and serviceChargeSharePercent must sum to 100 when rent includes the service charge",
    );
    this.invalidate(
      "serviceChargeSharePercent",
      "rentSharePercent and serviceChargeSharePercent must sum to 100 when rent includes the service charge",
    );
  }
});

// Unit names are unique per block (not per property) among live units only.
unitSchema.index(
  { blockId: 1, name: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);
unitSchema.index({ propertyId: 1, status: 1 });
unitSchema.index({ propertyId: 1, deletedAt: 1 });
unitSchema.index({ ownerId: 1, status: 1 });
unitSchema.index({ blockId: 1, floorLevel: 1 });
unitSchema.index({ propertyId: 1, blockId: 1 });
unitSchema.index({ ownerId: 1, propertyId: 1 });
// A tenant's own units.
unitSchema.index({ tenantId: 1 });
softDeletePlugin(unitSchema);

export type UnitDocument = InferSchemaType<typeof unitSchema>;

export const Unit = mongoose.models.Unit || model("Unit", unitSchema);
