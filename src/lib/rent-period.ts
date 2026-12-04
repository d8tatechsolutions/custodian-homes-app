import { currentPeriod } from "@/lib/invoicing";

/**
 * Pure rent-change helpers (client decision TEN-2), shared by the server, the
 * invoice generator and the rent dialog. The database side is `lib/rent-changes`.
 */

const DAY_MS = 86_400_000;

export interface RentChangeLike {
  _id?: unknown;
  fromAmount: number;
  toAmount: number;
  effectivePeriod: string;
  reason?: string;
  status: "scheduled" | "applied" | "cancelled";
  createdAt?: Date | string | null;
  appliedAt?: Date | string | null;
  cancelledAt?: Date | string | null;
}

/** The rent a lease charges for `period` ("YYYY-MM"). */
export function rentForPeriod(
  lease: { rentAmount: number; rentChanges?: RentChangeLike[] | null },
  period: string,
): number {
  const live = (lease.rentChanges ?? [])
    .filter((c) => c.status !== "cancelled")
    .sort((a, b) => a.effectivePeriod.localeCompare(b.effectivePeriod));
  let rent: number | null = null;
  for (const change of live) if (change.effectivePeriod <= period) rent = change.toAmount;
  if (rent !== null) return rent;
  // Every change is still ahead: the rent before the first of them.
  return live[0] ? live[0].fromAmount : lease.rentAmount;
}

export function nextPeriod(period: string): string {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
}

/** The first month a new rent may start: on or after today plus the notice. */
export function earliestRentChangePeriod(now: Date, noticeDays: number): string {
  const day = new Date(now.getTime() + Math.max(0, noticeDays) * DAY_MS);
  const period = currentPeriod(day);
  return day.getUTCDate() === 1 ? period : nextPeriod(period);
}

export function scheduledChange<C extends RentChangeLike>(lease: {
  rentChanges?: C[] | null;
}): C | null {
  return (lease.rentChanges ?? []).find((c) => c.status === "scheduled") ?? null;
}

export interface RentChangeView {
  id: string;
  fromAmount: number;
  toAmount: number;
  effectivePeriod: string;
  reason: string;
  status: RentChangeLike["status"];
  createdAt: string | null;
  appliedAt: string | null;
  cancelledAt: string | null;
}

/** Newest month first. */
export function rentChangeViews(lease: { rentChanges?: RentChangeLike[] | null }) {
  const iso = (d?: Date | string | null) => (d ? new Date(d).toISOString() : null);
  return [...(lease.rentChanges ?? [])]
    .sort((a, b) => b.effectivePeriod.localeCompare(a.effectivePeriod))
    .map(
      (c): RentChangeView => ({
        id: String(c._id ?? ""),
        fromAmount: c.fromAmount,
        toAmount: c.toAmount,
        effectivePeriod: c.effectivePeriod,
        reason: c.reason ?? "",
        status: c.status,
        createdAt: iso(c.createdAt),
        appliedAt: iso(c.appliedAt),
        cancelledAt: iso(c.cancelledAt),
      }),
    );
}
