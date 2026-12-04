import { computeDueDate, periodRange, rentDueDate } from "@/lib/invoicing";
import { type RentChangeLike, rentForPeriod } from "@/lib/rent-period";
import type { ServiceFeeBreakdownItem, UnitServiceFee } from "@/lib/service-fees";

export interface InvoiceLease {
  _id?: string | { toString(): string };
  id?: string;
  tenantId: string;
  tenantType?: "residential" | "commercial" | "owning";
  propertyId: string;
  ownerId: string;
  unitId?: string;
  billingAccountId?: string;
  rentAmount: number;
  // TEN-2: a month is billed at the rent in force that month.
  rentChanges?: RentChangeLike[] | null;
  frequency: string;
  startDate: Date;
  endDate?: Date | null;
  status?: string;
}

/** Emitted invoice fields, ready for numbered insert by the route. */
export interface InvoiceDraft {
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
  amountPaid: number;
  status: "pending";
  dueDate: Date;
  issuedAt: Date;
  rentAmount: number;
  serviceChargeAmount: number;
  rentIncludesServiceCharge: boolean;
  serviceFeeItems: ServiceFeeBreakdownItem[];
  /** INV-2: set when only part of the month is billed. */
  partMonth?: { days: number; ofDays: number } | null;
  /** INV-6: still unpaid from earlier months when this one was made (shown, not added). */
  broughtForward?: number;
}

/**
 * A property’s billing terms that shape a rent invoice (decisions 2026-12-03):
 * INV-1 the due day of the month, INV-2 whether a part month is charged by the
 * day. See `lib/property-billing`.
 */
export interface RentTerms {
  dueDay: number;
  prorate: boolean;
}

const DAY_MS = 86_400_000;
const utcDay = (d: Date) => {
  const x = new Date(d);
  return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
};

/** Days of `period` the lease covers, and the days in the month. */
export function leaseDaysIn(
  lease: { startDate: Date; endDate?: Date | null },
  period: string,
): { days: number; ofDays: number } {
  const { start, end } = periodRange(period);
  const ofDays = end.getUTCDate();
  const from = Math.max(start.getTime(), utcDay(lease.startDate));
  const to = Math.min(
    utcDay(end),
    lease.endDate ? utcDay(lease.endDate) : Number.POSITIVE_INFINITY,
  );
  const days = to < from ? 0 : Math.round((to - from) / DAY_MS) + 1;
  return { days: Math.min(days, ofDays), ofDays };
}

export type SkipReason = "already-generated" | "non-monthly" | "ended" | "future" | "owning-tenant";

export interface SkippedLease {
  leaseId: string;
  reason: SkipReason;
}

export interface GenerateResult {
  toCreate: InvoiceDraft[];
  skipped: SkippedLease[];
}

/**
 * Builds the draft doc for one lease-month. `invoiceNumber` is left as `""` —
 * numbering needs the atomic counter, so the route assigns it afterwards via
 * `nextInvoiceNumber`.
 *
 * When `serviceFee` is supplied, `amountDue` and the rent/service-fee
 * breakdown reflect the unit's configuration:
 *  - legacy inclusive rent: `amountDue = rentAmount` (the collected total) and
 *    the service fee is the agreed share of that total.
 *  - separate billing: `amountDue = rentAmount + serviceFee.total`.
 * Without `serviceFee`, `amountDue = rentAmount` and the service fee is 0.
 *
 * With `terms` (the property's billing settings), rent is due on the
 * property's due day of the same month (INV-1), and a month the lease only
 * partly covers is charged by the day when the property prorates (INV-2).
 * Without `terms`, the due date is the 5th of the next month (older invoices).
 */
export function buildInvoiceForLease(
  lease: InvoiceLease,
  period: string,
  now: Date,
  serviceFee: UnitServiceFee | null = null,
  terms: RentTerms | null = null,
): InvoiceDraft {
  let rentAmount = rentForPeriod(lease, period);
  let partMonth: InvoiceDraft["partMonth"] = null;
  if (terms?.prorate) {
    const covered = leaseDaysIn(lease, period);
    if (covered.days > 0 && covered.days < covered.ofDays) {
      const share = covered.days / covered.ofDays;
      partMonth = covered;
      rentAmount = Math.round(rentAmount * share);
      if (serviceFee && !serviceFee.rentIncludesServiceCharge) {
        const breakdown = serviceFee.breakdown.map((item) => ({
          ...item,
          amount: Math.round(item.amount * share),
        }));
        serviceFee = {
          ...serviceFee,
          breakdown,
          total: breakdown.reduce((sum, item) => sum + item.amount, 0),
        };
      }
    }
  }
  let amountDue: number;
  let rentAmountField: number;
  let serviceChargeAmountField: number;
  let rentIncludesServiceCharge = false;
  let serviceFeeItems: ServiceFeeBreakdownItem[] = [];

  if (serviceFee) {
    rentIncludesServiceCharge = serviceFee.rentIncludesServiceCharge;
    if (rentIncludesServiceCharge) {
      // Legacy inclusive rent: preserve the collected total and split it by
      // the agreed percentages until the lease is renewed.
      amountDue = rentAmount;
      rentAmountField = Math.round(rentAmount * (serviceFee.rentSharePercent / 100));
      serviceChargeAmountField = rentAmount - rentAmountField;
    } else {
      // Modern billing: rent and itemized service fee are separate lines.
      serviceChargeAmountField = serviceFee.total;
      amountDue = rentAmount + serviceChargeAmountField;
      rentAmountField = rentAmount;
      serviceFeeItems = serviceFee.breakdown;
    }
  } else {
    amountDue = rentAmount;
    rentAmountField = rentAmount;
    serviceChargeAmountField = 0;
  }

  return {
    invoiceNumber: "",
    tenantId: lease.tenantId,
    propertyId: lease.propertyId,
    leaseId: leaseIdOf(lease),
    unitId: lease.unitId ?? "",
    ownerId: lease.ownerId,
    billingAccountId: lease.billingAccountId ?? "",
    period,
    amountDue,
    amountPaid: 0,
    status: "pending",
    dueDate: terms ? rentDueDate(period, terms.dueDay, lease.startDate) : computeDueDate(period),
    issuedAt: now,
    rentAmount: rentAmountField,
    serviceChargeAmount: serviceChargeAmountField,
    rentIncludesServiceCharge,
    serviceFeeItems,
    partMonth,
  };
}

function leaseIdOf(lease: InvoiceLease): string {
  return String(lease._id ?? lease.id ?? "");
}

/**
 * Pure sync planner: decides which leases get a draft for `period` and why the
 * rest are skipped. Does not hit the DB and does not assign invoice numbers.
 * The future-start check runs after the ended check so a lease can only match
 * one reason (a lease that starts after the period end is never "ended").
 */
export function generateForPeriod(input: {
  leases: InvoiceLease[];
  existing: Array<{ leaseId: string }>;
  period: string;
  now: Date;
  // Optional per-lease service-fee breakdown, keyed by lease id.
  unitChargeByLeaseId?: Map<string, UnitServiceFee>;
  // Each property’s billing terms (INV-1, INV-2), keyed by property id.
  termsByPropertyId?: Map<string, RentTerms>;
}): GenerateResult {
  const { start: periodStart, end: periodEnd } = periodRange(input.period);
  const existingIds = new Set(input.existing.map((invoice) => invoice.leaseId));
  const toCreate: InvoiceDraft[] = [];
  const skipped: SkippedLease[] = [];
  const unitChargeByLeaseId = input.unitChargeByLeaseId ?? new Map();

  for (const lease of input.leases) {
    const leaseId = leaseIdOf(lease);
    if (lease.tenantType === "owning") {
      skipped.push({ leaseId, reason: "owning-tenant" });
      continue;
    }
    if (existingIds.has(leaseId)) {
      skipped.push({ leaseId, reason: "already-generated" });
      continue;
    }
    if (lease.frequency !== "monthly") {
      skipped.push({ leaseId, reason: "non-monthly" });
      continue;
    }
    if (
      lease.status === "ended" ||
      (lease.endDate != null && lease.endDate.getTime() < periodStart.getTime())
    ) {
      skipped.push({ leaseId, reason: "ended" });
      continue;
    }
    if (lease.startDate.getTime() > periodEnd.getTime()) {
      skipped.push({ leaseId, reason: "future" });
      continue;
    }
    toCreate.push(
      buildInvoiceForLease(
        lease,
        input.period,
        input.now,
        unitChargeByLeaseId.get(leaseId) ?? null,
        input.termsByPropertyId?.get(String(lease.propertyId)) ?? null,
      ),
    );
  }

  return { toCreate, skipped };
}
