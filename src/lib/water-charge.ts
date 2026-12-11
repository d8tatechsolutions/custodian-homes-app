import { roundFor } from "@/lib/currency";

/** The charge for a water reading: units used × the rate, to the shilling (cents in USD) (INV-7). Pure. */
export function waterCharge(previous: number, current: number, rate: number, currency?: string) {
  const units = Math.round((current - previous) * 100) / 100;
  return { units, amount: roundFor(currency, units * rate) };
}
