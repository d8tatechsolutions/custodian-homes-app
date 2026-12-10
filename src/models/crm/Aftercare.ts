import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * Handover and aftercare (CRM, client approval 2026-12-10).
 *
 * Snags: listed before handover; the buyer signs each one off. Keys can't be
 * marked handed over while any is open, unless the developer overrides with a
 * reason (audited).
 *
 * Defects: logged by the buyer with photos during the Defects Liability Period
 * (6 months by default), with a fix time (urgent 48 hours, normal 14 days),
 * assigned to one of the developer's Service providers (no contractor
 * accounts); the buyer confirms the fix.
 */

const timelineSchema = new Schema(
  {
    at: { type: Date, required: true },
    byUserId: { type: String, default: "" },
    status: { type: String, required: true },
    note: { type: String, default: "", maxlength: 1000 },
  },
  { _id: false },
);

const snagSchema = new Schema(
  {
    developerId: { type: String, required: true },
    developmentId: { type: String, required: true },
    reservationId: { type: String, required: true },
    unitId: { type: String, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    details: { type: String, default: "", trim: true, maxlength: 2000 },
    room: { type: String, default: "", trim: true, maxlength: 80 },
    photos: { type: [String], default: [] },
    status: { type: String, enum: ["open", "fixed", "signed_off"], default: "open" },
    createdByUserId: { type: String, required: true },
    fixedAt: { type: Date, default: null },
    signedOffAt: { type: Date, default: null },
    signedOffByUserId: { type: String, default: "" },
    timeline: { type: [timelineSchema], default: [] },
  },
  { timestamps: true },
);
snagSchema.index({ reservationId: 1, status: 1 });
snagSchema.index({ developerId: 1, status: 1 });

export const Snag =
  mongoose.models.Snag || model<InferSchemaType<typeof snagSchema>>("Snag", snagSchema);

const defectSchema = new Schema(
  {
    developerId: { type: String, required: true },
    developmentId: { type: String, required: true },
    reservationId: { type: String, required: true },
    unitId: { type: String, required: true },
    /** The buyer who logged it (empty when staff logged it for a buyer without an account). */
    buyerUserId: { type: String, default: "" },
    createdByUserId: { type: String, default: "" },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    details: { type: String, default: "", trim: true, maxlength: 3000 },
    photos: { type: [String], default: [] },
    urgency: { type: String, enum: ["urgent", "normal"], default: "normal" },
    /** When it must be fixed by (the SLA), from the project's fix times. */
    dueAt: { type: Date, required: true },
    /** A Service provider (`Vendor`) of the developer. */
    vendorId: { type: String, default: "" },
    status: {
      type: String,
      enum: ["open", "assigned", "fixed", "closed", "rejected"],
      default: "open",
    },
    fixedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    /** The SLA reminder for staff went out (once). */
    overdueNotifiedAt: { type: Date, default: null },
    timeline: { type: [timelineSchema], default: [] },
  },
  { timestamps: true },
);
defectSchema.index({ developerId: 1, status: 1, dueAt: 1 });
defectSchema.index({ buyerUserId: 1, createdAt: -1 });
defectSchema.index({ reservationId: 1 });

export const Defect =
  mongoose.models.Defect || model<InferSchemaType<typeof defectSchema>>("Defect", defectSchema);
