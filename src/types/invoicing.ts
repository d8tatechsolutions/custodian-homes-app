import type { DerivedInvoiceStatus, InvoiceMethod } from "@/lib/invoicing";

/**
 * Serialized invoice as returned by the invoicing API. `status` carries the
 * derived `"overdue"` value (the server never persists it) and `overdue` is
 * always present. Dates arrive as ISO strings via JSON.
 */
export interface Invoice {
  _id: string;
  invoiceNumber: string;
  tenantId: string;
  propertyId: string;
  leaseId: string;
  ownerId: string;
  period: string;
  amountDue: number;
  amountPaid: number;
  /** Rent portion of amountDue (the service fee is the rest). */
  rentAmount?: number;
  /** Aggregate service fee shown to tenants (item labels stay staff-only). */
  serviceChargeAmount?: number;
  rentIncludesServiceCharge?: boolean;
  /** Staff-only itemized snapshot; omitted on tenant responses. */
  serviceFeeItems?: Array<{ itemId: string; label: string; amount: number }>;
  status: DerivedInvoiceStatus;
  dueDate: string;
  /** Null for a draft (template); set when the invoice is issued. */
  issuedAt: string | null;
  paidAt?: string;
  method?: InvoiceMethod;
  notes?: string;
  paymentReference?: string;
  paymentDescription?: string;
  paidBy?: string;
  paidByRole?: string;
  overdue: boolean;
  /** rent, move_in (deposit and first month) or a one-off charge. */
  kind?: "rent" | "move_in" | "charge";
  /** The deposit part of amountDue (move-in invoices). */
  depositAmount?: number;
  /** Extra lines included in amountDue: balance brought forward, late fee, water. */
  lines?: Array<{ kind: string; label: string; amount: number }>;
  createdAt?: string;
  updatedAt?: string;
  /**
   * Which online rails the tenant can use on this invoice. `paystack` is
   * platform-wide; `mpesa` depends on the invoice owner's Daraja config.
   */
  online?: { paystack: boolean; mpesa: boolean };
}

/** Lease as returned by `/api/v1/leases`. Dates are ISO strings after JSON. */
export interface Lease {
  _id: string;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  unitId?: string;
  rentAmount: number;
  frequency: "monthly";
  startDate: string;
  endDate?: string | null;
  status: "active" | "ended";
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}
