import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { CURRENCY_CODES } from "@/lib/currency";
import {
  INVOICE_METHODS,
  INVOICE_STATUSES,
  type InvoiceMethod,
  type InvoiceStatus,
  PERIOD_REGEX,
} from "@/lib/invoicing";
import { softDeletePlugin } from "@/lib/mongoose-soft-delete";

export type { InvoiceMethod, InvoiceStatus };
export { INVOICE_METHODS, INVOICE_STATUSES };

export interface InvoiceServiceFeeItem {
  itemId: string;
  label: string;
  amount: number;
}

export interface IInvoice {
  invoiceNumber: string;
  tenantId: string;
  propertyId: string;
  leaseId: string;
  unitId?: string;
  ownerId: string;
  billingAccountId?: string;
  billingAdminId?: string;
  billingSnapshot?: {
    legalEntityName?: string;
    invoicePrefix?: string;
  };
  period: string;
  amountDue: number;
  /** KES when missing (client decision 2026-12-11). */
  currency?: string;
  amountPaid: number;
  status: InvoiceStatus;
  dueDate: Date;
  /** Set when the invoice is issued; null for a draft (template). */
  issuedAt: Date | null;
  paidAt?: Date;
  method?: InvoiceMethod;
  notes?: string;
  paymentReference?: string;
  paymentDescription?: string;
  paidBy?: string;
  paidByRole?: string;
  // Breakdown of amountDue into rent (→ owner) and service charge (→ caretaker).
  // Populated at generation time from the unit's service-charge configuration.
  rentAmount: number;
  serviceChargeAmount: number;
  rentIncludesServiceCharge: boolean;
  // Staff-only itemized snapshot. Tenant serialization omits this field.
  serviceFeeItems: InvoiceServiceFeeItem[];
  /**
   * What the invoice is for (client decisions 2026-12-03): monthly rent, the
   * move-in invoice (deposit and first month, TEN-1/DEP-1), or a one-off charge.
   */
  kind?: "rent" | "move_in" | "charge";
  /** The deposit part of amountDue (move-in invoices). Never rent, never commission. */
  depositAmount?: number;
  /** The application a move-in invoice belongs to. */
  applicationId?: string;
  /** Extra lines included in amountDue: late fee, water. */
  lines?: InvoiceLine[];
  /**
   * INV-6: what the tenant still owed from earlier months when this invoice
   * was made. Shown on the invoice; not part of amountDue (those invoices
   * stay open and are paid on their own).
   */
  broughtForward?: number;
  /** INV-2: a month the lease only partly covered, charged by the day. */
  partMonth?: { days: number; ofDays: number } | null;
  /** INV-8: months of rent this invoice covers (3 for a quarter). */
  months?: number;
  /** INV-5: reminders already sent to the tenant ("before", "due", "overdue-1".."overdue-4"). */
  remindersSent?: string[];
  /**
   * TSK-2: a charge to the tenant (a repair they pay for): why, the photos, and
   * the 7 days after it is issued in which they may dispute it.
   */
  charge?: {
    reason: string;
    photos: string[];
    taskId?: string;
    disputeUntil?: Date | null;
    dispute?: {
      status: "open" | "upheld" | "dropped";
      reason: string;
      at: Date;
      decidedBy?: string;
      decidedAt?: Date | null;
      note?: string;
    } | null;
  } | null;
  /** INV-9: waiting to be emailed to the tenant with its PDF. */
  emailQueued?: boolean;
  emailedAt?: Date | null;
  deletedAt?: Date | null;
}

export interface InvoiceLine {
  kind: "brought_forward" | "late_fee" | "water" | "other";
  label: string;
  amount: number;
}

const invoiceSchema = new Schema<IInvoice>(
  {
    // Assigned when the invoice is issued. Drafts are templates and carry "".
    invoiceNumber: { type: String, default: "" },
    tenantId: { type: String, required: true },
    propertyId: { type: String, required: true },
    leaseId: { type: String, default: "" },
    unitId: { type: String, default: "" },
    ownerId: { type: String, required: true },
    billingAccountId: { type: String, default: "" },
    billingAdminId: { type: String, default: "" },
    billingSnapshot: {
      type: new Schema(
        {
          legalEntityName: { type: String, default: "" },
          invoicePrefix: { type: String, default: "" },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    period: { type: String, required: true, match: PERIOD_REGEX },
    /** Currency of the amounts (client decision 2026-12-11); records made before it are KES. */
    currency: { type: String, enum: [...CURRENCY_CODES], default: "KES" },
    amountDue: { type: Number, required: true, min: 0 },
    amountPaid: { type: Number, default: 0 },
    status: { type: String, enum: [...INVOICE_STATUSES], default: "pending" },
    dueDate: { type: Date, required: true },
    issuedAt: { type: Date, default: Date.now },
    paidAt: { type: Date },
    method: { type: String, enum: [...INVOICE_METHODS] },
    notes: { type: String },
    paymentReference: { type: String, trim: true, default: "" },
    paymentDescription: { type: String, trim: true, default: "" },
    paidBy: { type: String },
    paidByRole: { type: String },
    rentAmount: { type: Number, required: true, min: 0, default: 0 },
    serviceChargeAmount: { type: Number, required: true, min: 0, default: 0 },
    rentIncludesServiceCharge: { type: Boolean, default: false },
    serviceFeeItems: {
      type: [
        new Schema<InvoiceServiceFeeItem>(
          {
            itemId: { type: String, required: true },
            label: { type: String, required: true },
            amount: { type: Number, required: true, min: 0 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    kind: { type: String, enum: ["rent", "move_in", "charge"], default: "rent" },
    depositAmount: { type: Number, min: 0, default: 0 },
    applicationId: { type: String, default: "" },
    lines: {
      type: [
        new Schema<InvoiceLine>(
          {
            kind: {
              type: String,
              enum: ["brought_forward", "late_fee", "water", "other"],
              required: true,
            },
            label: { type: String, required: true, maxlength: 150 },
            amount: { type: Number, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    broughtForward: { type: Number, min: 0, default: 0 },
    months: { type: Number, min: 1, max: 12, default: 1 },
    remindersSent: { type: [String], default: [] },
    charge: {
      type: new Schema(
        {
          reason: { type: String, default: "", maxlength: 500 },
          photos: { type: [String], default: [] },
          taskId: { type: String, default: "" },
          disputeUntil: { type: Date, default: null },
          dispute: {
            type: new Schema(
              {
                status: { type: String, enum: ["open", "upheld", "dropped"], required: true },
                reason: { type: String, default: "", maxlength: 1000 },
                at: { type: Date, required: true },
                decidedBy: { type: String, default: "" },
                decidedAt: { type: Date, default: null },
                note: { type: String, default: "", maxlength: 1000 },
              },
              { _id: false },
            ),
            default: null,
          },
        },
        { _id: false },
      ),
      default: null,
    },
    emailQueued: { type: Boolean, default: false },
    emailedAt: { type: Date, default: null },
    partMonth: {
      type: new Schema({ days: Number, ofDays: Number }, { _id: false }),
      default: null,
    },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  },
);

invoiceSchema.index({ ownerId: 1, period: 1 });
invoiceSchema.index({ billingAccountId: 1, period: 1 });
invoiceSchema.index({ tenantId: 1 });
invoiceSchema.index({ propertyId: 1, period: 1 });
invoiceSchema.index({ unitId: 1, period: 1 });
invoiceSchema.index({ status: 1, dueDate: 1 });
// INV-9: the email queue.
invoiceSchema.index({ emailQueued: 1, _id: 1 }, { partialFilterExpression: { emailQueued: true } });
invoiceSchema.index({ ownerId: 1, status: 1 });
invoiceSchema.index({ deletedAt: 1, issuedAt: -1 });
invoiceSchema.index(
  { applicationId: 1 },
  { partialFilterExpression: { applicationId: { $gt: "" } } },
);
// Invoice numbers are unique among live, issued invoices. Drafts carry no
// number ("") and are excluded, so any number of draft templates can coexist.
//
// Explicit names: these replace the legacy `invoiceNumber_1` and
// `leaseId_1_period_1` indexes (same keys, narrower filters). Distinct names let
// autoIndex build them without an options conflict; the legacy indexes are
// dropped by scripts/migrate-invoice-indexes.ts (R1, plan §2.4).
invoiceSchema.index(
  { invoiceNumber: 1 },
  {
    name: "invoiceNumber_issued_unique",
    unique: true,
    partialFilterExpression: { deletedAt: null, invoiceNumber: { $gt: "" } },
  },
);
// Generation idempotency: one live issued invoice per lease per period (manual
// invoices never set leaseId; drafts carry no number — both are excluded).
invoiceSchema.index(
  { leaseId: 1, period: 1 },
  {
    name: "leaseId_period_issued_unique",
    unique: true,
    partialFilterExpression: {
      leaseId: { $gt: "" },
      deletedAt: null,
      invoiceNumber: { $gt: "" },
    },
  },
);
softDeletePlugin(invoiceSchema);

export type InvoiceDocument = InferSchemaType<IInvoice>;

export const Invoice = mongoose.models.Invoice || model<IInvoice>("Invoice", invoiceSchema);
