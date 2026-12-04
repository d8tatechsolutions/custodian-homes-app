/**
 * How often a lease is billed (client decision INV-8, 2026-12-03). The lease's
 * rent stays the monthly amount; a quarterly, 6-monthly or yearly lease gets
 * one invoice at the start of each cycle for the months it covers. Pure:
 * shared by the server, the invoice generator and the lease dialog.
 */

export const LEASE_FREQUENCIES = ["monthly", "quarterly", "half-yearly", "yearly"] as const;
export type LeaseFrequency = (typeof LEASE_FREQUENCIES)[number];

export const CYCLE_MONTHS: Record<LeaseFrequency, number> = {
  monthly: 1,
  quarterly: 3,
  "half-yearly": 6,
  yearly: 12,
};

export const FREQUENCY_WORD: Record<LeaseFrequency, string> = {
  monthly: "Every month",
  quarterly: "Every 3 months",
  "half-yearly": "Every 6 months",
  yearly: "Every year",
};

export function cycleMonths(frequency: string | null | undefined): number {
  return CYCLE_MONTHS[(frequency ?? "monthly") as LeaseFrequency] ?? 1;
}

/** "YYYY-MM" plus `n` months. */
export function addMonths(period: string, n: number): string {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7)) - 1 + n;
  const y = year + Math.floor(month / 12);
  const m = ((month % 12) + 12) % 12;
  return `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** Whole months from `a` to `b` ("YYYY-MM"); negative when `b` is earlier. */
export function monthsBetween(a: string, b: string): number {
  return (
    (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 +
    (Number(b.slice(5, 7)) - Number(a.slice(5, 7)))
  );
}

/** The month a date falls in, in UTC. */
export function periodOf(date: Date | string): string {
  const d = new Date(date);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Whether `period` starts a billing cycle for the lease: counted from
 * `billingFrom` (set when the cycle changes) or the month the lease started.
 */
export function startsCycle(
  lease: { frequency?: string | null; billingFrom?: string | null; startDate: Date | string },
  period: string,
): boolean {
  const anchor = lease.billingFrom || periodOf(lease.startDate);
  const diff = monthsBetween(anchor, period);
  return diff >= 0 && diff % cycleMonths(lease.frequency) === 0;
}
