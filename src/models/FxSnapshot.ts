import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * Every currency's rate at one moment: 1 USD = `rates[code]` units (client
 * decision 2026-12-11). One row per fetch, so history is kept and a payment or
 * a report can use the rate of its own time. `check` records how far the
 * primary source was from the second source, per currency.
 */
const fxSnapshotSchema = new Schema(
  {
    base: { type: String, required: true, default: "USD" },
    rates: { type: Map, of: Number, required: true },
    /** "openexchangerates.org" (paid, hourly) or "exchangerate-api.com" (free, daily). */
    source: { type: String, required: true, trim: true },
    /** When the provider published these rates. */
    publishedAt: { type: Date, required: true },
    fetchedAt: { type: Date, required: true, default: () => new Date() },
    check: {
      source: { type: String, default: "" },
      /** Largest difference between the two sources, in percent. */
      maxDeviationPct: { type: Number, default: 0 },
      /** Currencies that differed by more than the allowed margin. */
      flagged: { type: [String], default: [] },
    },
  },
  { timestamps: true },
);

fxSnapshotSchema.index({ publishedAt: -1 });
fxSnapshotSchema.index({ fetchedAt: -1 });

export type FxSnapshotDocument = InferSchemaType<typeof fxSnapshotSchema>;

export const FxSnapshot =
  mongoose.models.FxSnapshot || model<FxSnapshotDocument>("FxSnapshot", fxSnapshotSchema);
