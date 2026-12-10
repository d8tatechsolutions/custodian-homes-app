import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { CURRENCY_CODES } from "@/lib/currency";

export const REMITTANCE_STATUSES = ["recorded", "confirmed", "disputed"] as const;
export type RemittanceStatus = (typeof REMITTANCE_STATUSES)[number];

/**
 * Money a property manager sent on to the owner for one month, when tenants pay
 * rent into the manager's account (client decision 2026-12-03). A record only:
 * nothing is paid through the platform. The manager records it, the owner
 * confirms or disputes it.
 */
const remittanceSchema = new Schema(
  {
    appointmentId: { type: String, required: true },
    propertyId: { type: String, required: true },
    ownerId: { type: String, required: true },
    managerUserId: { type: String, required: true },
    /** The month the money is for, YYYY-MM. */
    period: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    /** Currency of the amounts (client decision 2026-12-11); records made before it are KES. */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ["mpesa", "bank", "cash", "other"], required: true },
    reference: { type: String, default: "", trim: true, maxlength: 100 },
    note: { type: String, default: "", trim: true, maxlength: 2000 },
    paidOn: { type: Date, required: true },
    status: { type: String, enum: [...REMITTANCE_STATUSES], default: "recorded" },
    confirmedAt: { type: Date, default: null },
    disputedAt: { type: Date, default: null },
    disputeReason: { type: String, default: "", trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

remittanceSchema.index({ appointmentId: 1, period: 1, createdAt: -1 });
remittanceSchema.index({ ownerId: 1, status: 1 });

export type RemittanceDocument = InferSchemaType<typeof remittanceSchema>;

export const Remittance =
  mongoose.models.Remittance || model<RemittanceDocument>("Remittance", remittanceSchema);
