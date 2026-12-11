import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * Fingerprint of a listing photo (`lib/photo-match`), used to spot the same
 * photo reused on another property, also after it was changed. Looked up only
 * through the `sha` and `bands` indexes, so it stays fast at any size.
 */
const mediaFingerprintSchema = new Schema(
  {
    url: { type: String, required: true, trim: true },
    /** The whole picture's hash (version 1: 16 hex characters; now 64). */
    hash: { type: String, required: true, trim: true },
    version: { type: Number, default: 1 },
    /** SHA-256 of the file. */
    sha: { type: String, default: "" },
    /** Hashes of the picture and its crops, and their least certain bits. */
    hashes: { type: [String], default: undefined },
    weak: { type: [String], default: undefined },
    /** Index entries: copies share at least one. */
    bands: { type: [Number], default: undefined },
    /** Almost nothing in the picture: only exact copies match. */
    plain: { type: Boolean, default: undefined },
    unreadable: { type: Boolean, default: undefined },
    listingId: { type: String, required: true, trim: true },
    propertyId: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

mediaFingerprintSchema.index({ listingId: 1, url: 1 }, { unique: true });
mediaFingerprintSchema.index({ propertyId: 1 });
mediaFingerprintSchema.index({ url: 1 });
mediaFingerprintSchema.index({ sha: 1 }, { partialFilterExpression: { sha: { $gt: "" } } });
mediaFingerprintSchema.index({ bands: 1 });
mediaFingerprintSchema.index({ version: 1 });

export type MediaFingerprintDocument = InferSchemaType<typeof mediaFingerprintSchema>;

export const MediaFingerprint =
  mongoose.models.MediaFingerprint ||
  model<MediaFingerprintDocument>("MediaFingerprint", mediaFingerprintSchema);
