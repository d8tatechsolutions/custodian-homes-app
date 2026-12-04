/**
 * How each property bills its tenants (client decisions 2026-12-03). Pure:
 * shared by the server and the settings screen. Every field has a default, so
 * a property that never set them keeps working.
 *
 * - INV-1 dueDay: rent for a month is due on this day of the same month.
 * - INV-2 prorate: charge a part first or last month by the day.
 * - DEP-1 depositMonths: the deposit billed before move-in (months of rent).
 * - DEP-4 noticeDays: notice a tenant gives before moving out.
 * - TEN-2 rentNoticeDays: notice before a rent change takes effect.
 * - INV-4 lateFee: a percentage of the unpaid balance, capped, after N days.
 * - INV-7 waterRate: KES per cubic metre for metered water (0 = not metered).
 */
export interface PropertyBilling {
  dueDay: number;
  prorate: boolean;
  depositMonths: number;
  noticeDays: number;
  rentNoticeDays: number;
  lateFee: { percent: number; cap: number; afterDays: number };
  /** Set by the server when the late fee is turned on: only invoices due after it get one. */
  lateFeeFrom?: Date | string | null;
  waterRate: number;
}

export const DEFAULT_BILLING: PropertyBilling = {
  dueDay: 5,
  prorate: false,
  depositMonths: 1,
  noticeDays: 30,
  rentNoticeDays: 30,
  lateFee: { percent: 0, cap: 0, afterDays: 7 },
  waterRate: 0,
};

/** A property's billing settings with every missing value filled in. */
export function billingFor(
  property: { billing?: Partial<PropertyBilling> | null } | null | undefined,
): PropertyBilling {
  const b = property?.billing ?? {};
  return {
    ...DEFAULT_BILLING,
    ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined && v !== null)),
    lateFee: { ...DEFAULT_BILLING.lateFee, ...(b.lateFee ?? {}) },
  } as PropertyBilling;
}
