import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * "Notify me" requests from people outside the launch countries who wanted a
 * business account (decision 2026-12-10). One row per email and account kind;
 * a repeat request only refreshes the date.
 */
const launchInterestSchema = new Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    choice: {
      type: String,
      enum: ["owner", "manager", "developer", "broker"],
      required: true,
    },
    /** The dial code they chose (for example +256), so we know where demand comes from. */
    dial: { type: String, default: "", maxlength: 6 },
    /** The country their connection came from, when the host reports it. */
    ipCountry: { type: String, default: "", maxlength: 2 },
    notifiedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

launchInterestSchema.index({ email: 1, choice: 1 }, { unique: true });
launchInterestSchema.index({ createdAt: -1 });

export const LaunchInterest =
  mongoose.models.LaunchInterest ||
  model<InferSchemaType<typeof launchInterestSchema>>("LaunchInterest", launchInterestSchema);
