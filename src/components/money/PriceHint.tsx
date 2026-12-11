"use client";

import { usePublicRates, useVisitorCurrency } from "@/hooks/use-visitor-currency";
import { convertMoney, currencyOf, formatMoney } from "@/lib/currency";
import { cn } from "@/lib/utils";

/**
 * "≈ $100.00": a listed price in the visitor's own currency at today's rate
 * (client decision 2026-12-11). Nothing when it is already in their currency
 * or no rate is known; the listed price always stays beside it.
 */
export function PriceHint({
  amount,
  currency,
  className,
}: {
  amount: number;
  /** The listed price's currency; missing = KES. */
  currency?: string;
  className?: string;
}) {
  const mine = useVisitorCurrency();
  const needed = mine !== null && mine !== currencyOf(currency);
  const quote = usePublicRates(needed);
  if (!needed || !quote || !(amount > 0)) return null;
  const value = convertMoney(amount, currency, mine, quote.rates);
  if (value === null) return null;
  return (
    <span className={cn("text-xs tabular-nums text-muted-foreground", className)}>
      ≈ {formatMoney(value, mine)}
    </span>
  );
}
