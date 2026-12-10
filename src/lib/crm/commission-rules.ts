/**
 * Pure commission rules for development sales (CRM, client decisions 2026-12-10):
 *
 * - One commission per sale: the project broker's rate × price when a broker is
 *   credited, else the project's staff rate × price.
 * - The developer's shares divide it: in-house staff and at most one broker,
 *   adding up to 100%.
 * - It is earned in steps (default: half at booking, half when 50% of the price
 *   is paid); each step is earned once per person.
 */

const MONEY = (value: number) => Math.round(value * 100) / 100;

export interface CommissionStep {
  trigger: "booking" | "paid_percent" | "sold";
  paidPercent: number;
  share: number;
}

export interface Split {
  userId: string;
  kind: "staff" | "broker";
  share: number;
}

/** The whole commission on a sale. */
export function commissionPool(input: {
  price: number;
  brokerRatePercent: number | null;
  staffRatePercent: number;
}): number {
  const rate = input.brokerRatePercent ?? input.staffRatePercent;
  if (!(rate > 0) || !(input.price > 0)) return 0;
  return MONEY((input.price * rate) / 100);
}

/** The steps a booking has reached (their index in the project's list). */
export function stepsReached(
  steps: CommissionStep[],
  booking: { status: string; price: number; paid: number },
): number[] {
  const live = booking.status === "confirmed" || booking.status === "sold";
  if (!live) return [];
  const paidPct = booking.price > 0 ? (booking.paid / booking.price) * 100 : 0;
  const reached: number[] = [];
  steps.forEach((step, i) => {
    if (step.trigger === "booking") reached.push(i);
    else if (step.trigger === "sold" && booking.status === "sold") reached.push(i);
    else if (step.trigger === "paid_percent" && paidPct + 1e-9 >= step.paidPercent) reached.push(i);
  });
  return reached;
}

/** True when the shares can be used: at most one broker, adding up to 100. */
export function splitsReady(splits: Split[]): boolean {
  if (splits.length === 0) return false;
  if (splits.filter((s) => s.kind === "broker").length > 1) return false;
  const total = splits.reduce((sum, s) => sum + s.share, 0);
  return Math.abs(total - 100) < 0.001;
}

/** Earned rows for the reached steps: pool × person's share × step's share. */
export function earnedRows(
  pool: number,
  splits: Split[],
  steps: CommissionStep[],
  reached: number[],
): { userId: string; party: "staff" | "broker"; step: number; amount: number }[] {
  if (pool <= 0 || !splitsReady(splits)) return [];
  const rows: { userId: string; party: "staff" | "broker"; step: number; amount: number }[] = [];
  for (const index of reached) {
    const step = steps[index];
    if (!step) continue;
    for (const split of splits) {
      const amount = MONEY((pool * split.share * step.share) / 10_000);
      if (amount > 0) rows.push({ userId: split.userId, party: split.kind, step: index, amount });
    }
  }
  return rows;
}

/** A person's balance: earned − advances − payouts − clawbacks. */
export function commissionBalance(
  rows: { type: "earned" | "advance" | "payout" | "clawback"; amount: number }[],
): { earned: number; advances: number; paid: number; clawedBack: number; owed: number } {
  const sum = (type: string) =>
    MONEY(rows.filter((r) => r.type === type).reduce((total, r) => total + r.amount, 0));
  const earned = sum("earned");
  const advances = sum("advance");
  const paid = sum("payout");
  const clawedBack = sum("clawback");
  return { earned, advances, paid, clawedBack, owed: MONEY(earned - advances - paid - clawedBack) };
}
