import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { CURRENCY_CODES } from "@/lib/currency";

/**
 * One payment against one invoice (client decision PAY-4, 2026-12-03): every
 * part payment keeps its own date, method, reference and receipt number.
 *
 * recorded: counts towards the invoice. pending_confirmation: cash a caretaker
 * recorded, waiting for the owner or manager to confirm (PAY-2); it does not
 * count yet. reversed: taken back with a reason (PAY-6); kept as history.
 * declined: a caretaker's entry the owner did not confirm.
 */
export const INVOICE_PAYMENT_STATUSES = [
  "recorded",
  "pending_confirmation",
  "reversed",
  "declined",
] as const;
export type InvoicePaymentStatus = (typeof INVOICE_PAYMENT_STATUSES)[number];

export const INVOICE_PAYMENT_SOURCES = ["manual", "mpesa", "paystack", "credit"] as const;

const invoicePaymentSchema = new Schema(
  {
    invoiceId: { type: String, required: true },
    tenantId: { type: String, required: true },
    propertyId: { type: String, required: true },
    ownerId: { type: String, required: true },
    /** The invoice's currency; the amount is in it (client decision 2026-12-11). */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, required: true },
    reference: { type: String, default: "", trim: true, maxlength: 100 },
    notes: { type: String, default: "", trim: true, maxlength: 2000 },
    paidOn: { type: Date, required: true },
    source: { type: String, enum: [...INVOICE_PAYMENT_SOURCES], default: "manual" },
    status: { type: String, enum: [...INVOICE_PAYMENT_STATUSES], default: "recorded" },
    /** Receipt number: the invoice number and a running count, e.g. INV-0042-R2. */
    receiptNumber: { type: String, default: "" },
    /**
     * Paid in another currency (e.g. M-Pesa in KES for a USD invoice): what was
     * paid and the rate frozen at that moment; `amount` is the invoice-currency
     * value. Null when paid in the invoice's own currency.
     */
    fx: {
      type: new Schema(
        {
          paidCurrency: { type: String, enum: [...CURRENCY_CODES], required: true },
          paidAmount: { type: Number, required: true, min: 0 },
          /** 1 invoice-currency unit = rate paid-currency units. */
          rate: { type: Number, required: true, min: 0 },
          source: { type: String, default: "" },
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    recordedByUserId: { type: String, required: true },
    recordedByRole: { type: String, required: true },
    confirmedByUserId: { type: String, default: "" },
    confirmedAt: { type: Date, default: null },
    reversedByUserId: { type: String, default: "" },
    reversedAt: { type: Date, default: null },
    reversalReason: { type: String, default: "", trim: true, maxlength: 500 },
    /** Online payments: the provider's reference row (`Payment`). */
    providerPaymentId: { type: String, default: "" },
    /** For staff to look at: an online amount that did not match (PAY-1). */
    needsReview: { type: Boolean, default: false },
    reviewNote: { type: String, default: "", maxlength: 500 },
    /** INV-9: when the PDF receipt was emailed (claimed once). */
    receiptEmailedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

invoicePaymentSchema.index({ invoiceId: 1, createdAt: 1 });
invoicePaymentSchema.index({ tenantId: 1, paidOn: -1 });
invoicePaymentSchema.index({ ownerId: 1, status: 1 });
invoicePaymentSchema.index({ propertyId: 1, paidOn: -1 });
invoicePaymentSchema.index({ needsReview: 1, ownerId: 1 });
// One ledger row per online payment, however often the provider calls back.
invoicePaymentSchema.index(
  { providerPaymentId: 1 },
  { unique: true, partialFilterExpression: { providerPaymentId: { $gt: "" } } },
);

export type InvoicePaymentDocument = InferSchemaType<typeof invoicePaymentSchema>;

export const InvoicePayment =
  mongoose.models.InvoicePayment ||
  model<InvoicePaymentDocument>("InvoicePayment", invoicePaymentSchema);

/**
 * Money a tenant paid beyond what was owed (PAY-1), kept as credit for their
 * next invoice, or refunded (PAY-8). One running balance per tenant record.
 */
const tenantCreditSchema = new Schema(
  {
    tenantId: { type: String, required: true },
    ownerId: { type: String, required: true },
    propertyId: { type: String, required: true },
    kind: {
      type: String,
      enum: ["overpayment", "applied", "refund", "deposit_refund"],
      required: true,
    },
    /** + adds credit, − uses it. */
    /** Credit is kept per currency and only used on invoices in the same currency. */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    amount: { type: Number, required: true },
    invoiceId: { type: String, default: "" },
    method: { type: String, default: "" },
    reference: { type: String, default: "", maxlength: 100 },
    reason: { type: String, default: "", maxlength: 500 },
    byUserId: { type: String, required: true },
  },
  { timestamps: true },
);
tenantCreditSchema.index({ tenantId: 1, createdAt: -1 });

export const TenantCredit =
  mongoose.models.TenantCredit ||
  model<InferSchemaType<typeof tenantCreditSchema>>("TenantCredit", tenantCreditSchema);
