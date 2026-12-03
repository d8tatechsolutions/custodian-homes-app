import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { CHECK_REASON_CODES } from "@/lib/listing-check/rules";

export const CHECK_SUBJECTS = ["sale", "broker", "property"] as const;
export type CheckSubject = (typeof CHECK_SUBJECTS)[number];

/** A finding as stored on the listing itself (codes only: safe to show the lister). */
export const checkReasonSchema = new Schema(
  {
    code: { type: String, enum: [...CHECK_REASON_CODES], required: true },
    field: { type: String, enum: ["name", "description", "area", "location"], default: undefined },
    count: { type: Number, min: 0, default: undefined },
  },
  { _id: false },
);

/**
 * One run of the automatic listing check (client decision 2026-12-03), kept
 * for the system admin: what was found and which other homes matched. The
 * listing keeps only the reason codes; the matches stay here because they
 * name other people's homes.
 */
const listingCheckSchema = new Schema(
  {
    subject: { type: String, enum: [...CHECK_SUBJECTS], required: true },
    subjectId: { type: String, required: true, trim: true },
    listerId: { type: String, required: true, trim: true },
    passed: { type: Boolean, required: true },
    reasons: { type: [checkReasonSchema], default: [] },
    matches: {
      type: [
        {
          subject: { type: String, enum: [...CHECK_SUBJECTS], required: true },
          id: { type: String, required: true },
          title: { type: String, default: "" },
          place: { type: String, default: "" },
          why: { type: String, enum: ["name", "address", "owner_phone"], required: true },
          _id: false,
        },
      ],
      default: [],
    },
    photosChecked: { type: Number, min: 0, default: 0 },
    durationMs: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true },
);

listingCheckSchema.index({ subject: 1, subjectId: 1, createdAt: -1 });

export type ListingCheckDocument = InferSchemaType<typeof listingCheckSchema>;

export const ListingCheck =
  mongoose.models.ListingCheck || model<ListingCheckDocument>("ListingCheck", listingCheckSchema);
