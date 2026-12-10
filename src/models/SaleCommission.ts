import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { CURRENCY_CODES } from "@/lib/currency";

export const SALE_COMMISSION_STATUSES = [
  "owed",
  "paid",
  "confirmed",
  "disputed",
  "cancelled",
] as const;
export type SaleCommissionStatus = (typeof SALE_COMMISSION_STATUSES)[number];

/**
 * A broker's commission on a sale (client decision 2026-12-02). Recorded when
 * the owner marks the listing sold and says the broker's client bought it:
 * amount = rate × final sale price. Nothing moves through the platform: the
 * owner pays the broker directly and marks it paid; the broker confirms or
 * disputes; the system admin settles a dispute.
 *
 * owed → paid (owner) → confirmed (broker)
 * owed | paid → disputed (broker) → owed with a corrected amount, or cancelled (system admin)
 */
const saleCommissionSchema = new Schema(
  {
    saleListingId: { type: String, required: true, trim: true },
    ownerId: { type: String, required: true, trim: true },
    brokerUserId: { type: String, required: true, trim: true },
    propertyId: { type: String, required: true, trim: true },
    unitId: { type: String, trim: true, default: "" },
    /** Listing title when it was sold. */
    title: { type: String, trim: true, default: "" },
    /** KES. */
    /** Currency of the amounts (client decision 2026-12-11); records made before it are KES. */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    finalPrice: { type: Number, required: true, min: 1 },
    rateBps: { type: Number, required: true, min: 1, max: 10000 },
    /** KES, whole shillings. */
    amount: { type: Number, required: true, min: 0 },
    status: { type: String, enum: [...SALE_COMMISSION_STATUSES], default: "owed" },
    paidMarkedAt: { type: Date, default: null },
    paidNote: { type: String, trim: true, maxlength: 500, default: "" },
    confirmedAt: { type: Date, default: null },
    disputedAt: { type: Date, default: null },
    disputeReason: { type: String, trim: true, maxlength: 1000, default: "" },
    resolvedByUserId: { type: String, default: "" },
    resolvedAt: { type: Date, default: null },
    resolutionNote: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { timestamps: true },
);

saleCommissionSchema.index({ saleListingId: 1 }, { unique: true });
saleCommissionSchema.index({ ownerId: 1, createdAt: -1 });
saleCommissionSchema.index({ brokerUserId: 1, createdAt: -1 });
saleCommissionSchema.index({ status: 1, createdAt: -1 });

export type SaleCommissionDocument = InferSchemaType<typeof saleCommissionSchema>;

export const SaleCommission =
  mongoose.models.SaleCommission ||
  model<SaleCommissionDocument>("SaleCommission", saleCommissionSchema);
