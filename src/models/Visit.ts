import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

export const VISIT_STATUSES = ["booked", "cancelled", "completed"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export const VISIT_OUTCOMES = ["successful", "not-interested", "no-show"] as const;
export type VisitOutcome = (typeof VISIT_OUTCOMES)[number];

/**
 * A tenant's visit to a vacant unit (or a building without units), hosted by
 * the property's caretaker/agent, else custodian, else owner (decision
 * 2026-12-02). Double booking is impossible: while a visit is "booked", the
 * same host, the same unit and the same tenant can't hold another visit that
 * starts at the same time — enforced by unique indexes, not only in code.
 */
const visitSchema = new Schema(
  {
    propertyId: { type: String, required: true },
    ownerId: { type: String, required: true },
    unitId: { type: String, default: "" },
    /** The unit, or `property:<id>` for a building with no units. */
    unitKey: { type: String, required: true },
    tenantUserId: { type: String, required: true },
    hostUserId: { type: String, required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    status: { type: String, enum: [...VISIT_STATUSES], default: "booked" },
    outcome: { type: String, enum: [...VISIT_OUTCOMES, null], default: null },
    note: { type: String, default: "", maxlength: 500 },
    cancelledById: { type: String, default: "" },
    cancelReason: { type: String, default: "", maxlength: 300 },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

const booked = { partialFilterExpression: { status: "booked" }, unique: true };
visitSchema.index({ hostUserId: 1, startsAt: 1 }, booked);
visitSchema.index({ unitKey: 1, startsAt: 1 }, booked);
visitSchema.index({ tenantUserId: 1, startsAt: 1 }, booked);
visitSchema.index({ propertyId: 1, startsAt: 1 });
visitSchema.index({ tenantUserId: 1, status: 1, startsAt: 1 });
visitSchema.index({ status: 1, startsAt: 1 });

export type VisitDocument = InferSchemaType<typeof visitSchema>;

export const Visit = mongoose.models.Visit || model("Visit", visitSchema);
