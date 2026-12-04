/** The charge for a water reading: units used × the rate, to the shilling (INV-7). Pure. */
export function waterCharge(previous: number, current: number, rate: number) {
  const units = Math.round((current - previous) * 100) / 100;
  return { units, amount: Math.round(units * rate) };
}
