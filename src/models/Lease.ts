import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { CURRENCY_CODES } from "@/lib/currency";
import { softDeletePlugin } from "@/lib/mongoose-soft-delete";

export interface ILease {
  tenantId: string;
  propertyId: string;
  ownerId: string;
  unitId: string;
  billingAccountId?: string;
  rentAmount: number;
  /** KES when missing (client decision 2026-12-11). */
  currency?: string;
  /** INV-8: how often rent is billed (the rent stays the monthly amount). */
  frequency: "monthly" | "quarterly" | "half-yearly" | "yearly";
  /** INV-8: the month the current billing cycle counts from (set when it changes). */
  billingFrom?: string;
  startDate: Date;
  endDate?: Date;
  status: "active" | "ended";
  notes?: string;
  rentChanges?: IRentChange[];
  renewals?: ILeaseRenewal[];
  /** The end date the 60-day renewal reminder was sent for (TEN-3). */
  renewalReminderFor?: Date | null;
  /** The end date the "ends today" reminder was sent for (TEN-3). */
  endReminderFor?: Date | null;
  deletedAt?: Date | null;
}

/** A lease term set or renewed (client decision TEN-3). `null` = month to month. */
export interface ILeaseRenewal {
  _id?: unknown;
  previousEndDate: Date | null;
  newEndDate: Date | null;
  byUserId: string;
  createdAt?: Date;
}

const renewalSchema = new Schema<ILeaseRenewal>(
  {
    previousEndDate: { type: Date, default: null },
    newEndDate: { type: Date, default: null },
    byUserId: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

/**
 * A rent change (client decision TEN-2): set by the owner or property manager
 * with notice, taking effect from a month. `rentAmount` becomes `toAmount`
 * once that month starts; cancelled and applied changes stay as history.
 */
export interface IRentChange {
  _id?: unknown;
  fromAmount: number;
  toAmount: number;
  effectivePeriod: string;
  reason?: string;
  status: "scheduled" | "applied" | "cancelled";
  byUserId: string;
  createdAt?: Date;
  appliedAt?: Date | null;
  cancelledAt?: Date | null;
  cancelledByUserId?: string;
}

const rentChangeSchema = new Schema<IRentChange>(
  {
    fromAmount: { type: Number, required: true, min: 0 },
    toAmount: { type: Number, required: true, min: 0 },
    effectivePeriod: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    reason: { type: String, default: "", maxlength: 500 },
    status: {
      type: String,
      enum: ["scheduled", "applied", "cancelled"],
      default: "scheduled",
    },
    byUserId: { type: String, required: true },
    appliedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledByUserId: { type: String, default: "" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const leaseSchema = new Schema<ILease>(
  {
    tenantId: { type: String, required: true },
    propertyId: { type: String, required: true },
    ownerId: { type: String, required: true },
    // The unit this lease bills for. Authoritative occupancy pointer (D2-A);
    // `Unit.tenantId`/`status` are a cache written only by `lib/allocation.ts`.
    unitId: { type: String, default: "" },
    // Billing account responsible for issuing rent invoices for this lease.
    billingAccountId: { type: String, default: "" },
    /** Currency of the amounts (client decision 2026-12-11); records made before it are KES. */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    rentAmount: { type: Number, required: true, min: 0 },
    frequency: {
      type: String,
      enum: ["monthly", "quarterly", "half-yearly", "yearly"],
      default: "monthly",
    },
    billingFrom: { type: String, default: "" },
    startDate: { type: Date, required: true },
    endDate: { type: Date },
    status: { type: String, enum: ["active", "ended"], default: "active" },
    notes: { type: String },
    rentChanges: { type: [rentChangeSchema], default: [] },
    renewals: { type: [renewalSchema], default: [] },
    renewalReminderFor: { type: Date, default: null },
    endReminderFor: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  },
);

leaseSchema.index({ ownerId: 1 });
leaseSchema.index({ tenantId: 1 });
leaseSchema.index({ propertyId: 1 });
leaseSchema.index({ unitId: 1, status: 1 });
leaseSchema.index({ ownerId: 1, status: 1 });
leaseSchema.index({ propertyId: 1, status: 1 });
leaseSchema.index({ ownerId: 1, propertyId: 1 });
// One active lease per tenant per unit among live leases; a tenant may hold
// multiple active leases on different units. Ended/deleted leases remain as
// history.
leaseSchema.index(
  { tenantId: 1, unitId: 1 },
  {
    unique: true,
    name: "lease_active_tenant_unit_unique",
    partialFilterExpression: { status: "active", deletedAt: null },
  },
);
// The daily step that applies rent changes once their month starts.
leaseSchema.index({ "rentChanges.status": 1, "rentChanges.effectivePeriod": 1 });
// The daily renewal reminders: active leases ending soon.
leaseSchema.index({ status: 1, endDate: 1 });
leaseSchema.index({ deletedAt: 1, createdAt: -1 });
softDeletePlugin(leaseSchema);

export type LeaseDocument = InferSchemaType<ILease>;

export const Lease = mongoose.models.Lease || model<ILease>("Lease", leaseSchema);
