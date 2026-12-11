import mongoose, { model, Schema } from "mongoose";
import { CURRENCY_CODES } from "@/lib/currency";

/**
 * A unit's water meter reading for a month (client decision INV-7): entered
 * by the caretaker (or anyone who manages invoices there), charged at the
 * property's water rate. `billed` once it is a line on an invoice.
 */
export interface IWaterReading {
  propertyId: string;
  ownerId: string;
  unitId: string;
  tenantId: string;
  period: string;
  previousReading: number;
  currentReading: number;
  units: number;
  rate: number;
  amount: number;
  currency?: string;
  status: "recorded" | "billed";
  invoiceId: string;
  photo?: string;
  enteredByUserId: string;
  createdAt?: Date;
}

const waterReadingSchema = new Schema<IWaterReading>(
  {
    propertyId: { type: String, required: true },
    ownerId: { type: String, required: true },
    unitId: { type: String, required: true },
    tenantId: { type: String, default: "" },
    period: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    previousReading: { type: Number, required: true, min: 0 },
    currentReading: { type: Number, required: true, min: 0 },
    units: { type: Number, required: true, min: 0 },
    rate: { type: Number, required: true, min: 0 },
    amount: { type: Number, required: true, min: 0 },
    /** The property's currency when it was read; missing = KES. */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    status: { type: String, enum: ["recorded", "billed"], default: "recorded" },
    invoiceId: { type: String, default: "" },
    photo: { type: String, default: "" },
    enteredByUserId: { type: String, required: true },
  },
  { timestamps: true },
);

// One reading per unit per month.
waterReadingSchema.index({ unitId: 1, period: 1 }, { unique: true });
waterReadingSchema.index({ unitId: 1, status: 1, period: 1 });
waterReadingSchema.index({ propertyId: 1, period: 1 });

export const WaterReading =
  mongoose.models.WaterReading || model<IWaterReading>("WaterReading", waterReadingSchema);
