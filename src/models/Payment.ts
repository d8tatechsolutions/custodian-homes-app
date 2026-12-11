import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import {
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  type PaymentProviderName,
  type PaymentStatus,
} from "@/lib/payments/provider";

export type { PaymentProviderName, PaymentStatus };
export { PAYMENT_PROVIDERS, PAYMENT_STATUSES };

export interface IPayment {
  provider: PaymentProviderName;
  providerReference: string;
  invoiceId: string;
  tenantId: string;
  unitId?: string;
  ownerId: string;
  billingAccountId?: string;
  payeeUserId?: string;
  propertyId: string;
  amountMinor: number;
  currency: string;
  status: PaymentStatus;
  authorizationUrl?: string;
  channel?: string;
  paidAt?: Date;
  initiatedAt: Date;
  expiresAt: Date;
  lastEvent?: string;
  rawEvent?: unknown;
  notes?: string[];
  /** Charged in another currency than the invoice's: the frozen conversion. */
  fx?: {
    invoiceCurrency: string;
    invoiceAmount: number;
    rate: number;
    marketRate: number;
    source: string;
    publishedAt: string;
  } | null;
}

const paymentSchema = new Schema<IPayment>(
  {
    provider: { type: String, enum: [...PAYMENT_PROVIDERS], required: true },
    providerReference: { type: String, required: true },
    invoiceId: { type: String, required: true },
    tenantId: { type: String, required: true },
    unitId: { type: String, default: "" },
    ownerId: { type: String, required: true },
    billingAccountId: { type: String, default: "" },
    /** Whose M-Pesa account took the money when it was not the owner's (a manager's). */
    payeeUserId: { type: String, default: "" },
    propertyId: { type: String, required: true },
    amountMinor: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "KES" },
    status: { type: String, enum: [...PAYMENT_STATUSES], default: "pending" },
    authorizationUrl: { type: String },
    channel: { type: String },
    paidAt: { type: Date },
    initiatedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    lastEvent: { type: String },
    rawEvent: { type: Schema.Types.Mixed },
    notes: { type: [String], default: [] },
    // Charged in another currency (client decision 2026-12-11): what it pays
    // off in the invoice's currency, at the rate shown to the tenant.
    fx: {
      type: new Schema(
        {
          invoiceCurrency: { type: String, required: true },
          invoiceAmount: { type: Number, required: true },
          rate: { type: Number, required: true },
          marketRate: { type: Number, required: true },
          source: { type: String, default: "" },
          publishedAt: { type: String, default: "" },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

// One attempt per provider reference; this unique index is the idempotency
// mutex that makes staff-vs-webhook races settle exactly once.
paymentSchema.index({ provider: 1, providerReference: 1 }, { unique: true });
paymentSchema.index({ invoiceId: 1, status: 1 });
// At most one live checkout window per invoice; the pending-only partial index
// is the concurrency mutex that stops two initiates minting two pending rows.
paymentSchema.index(
  { invoiceId: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } },
);
paymentSchema.index({ tenantId: 1, createdAt: -1 });
paymentSchema.index({ ownerId: 1, createdAt: -1 });
paymentSchema.index({ billingAccountId: 1, createdAt: -1 });
// Pending checkouts self-expire 90 minutes after initiation; successful,
// failed and abandoned rows are kept as history.
paymentSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, partialFilterExpression: { status: "pending" } },
);

/**
 * Copies a payment doc, stripping the `rawEvent` audit field (never needed by
 * clients and potentially large).
 */
export function serializePayment<T extends { rawEvent?: unknown }>(doc: T): Omit<T, "rawEvent"> {
  const { rawEvent: _rawEvent, ...rest } = doc;
  void _rawEvent;
  return rest;
}

export type PaymentDocument = InferSchemaType<IPayment>;

export const Payment = mongoose.models.Payment || model<IPayment>("Payment", paymentSchema);
