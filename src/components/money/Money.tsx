"use client";

import { T } from "@/components/i18n/T";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useFxRate, useReleaseFlags } from "@/hooks/use-fx";
import { currencyOf, formatMoney } from "@/lib/currency";
import { formatDual, isCurrency } from "@/lib/fx-math";
import { cn } from "@/lib/utils";

interface MoneyProps {
  amount: number;
  /** Missing = KES. The converted line is for KES and USD only. */
  currency?: string;
  /** Force the converted line on/off; defaults to the FX display flag. */
  showConverted?: boolean;
  /** Use this rate instead of today's (e.g. a payment's historical rate). */
  rate?: number;
  rateDate?: string;
  className?: string;
  layout?: "inline" | "stacked";
}

/**
 * Displays an amount with its approximate equivalent in the other currency:
 * `Ksh 12,950 · ≈ $100.21`. The tooltip shows the rate and its date.
 */
export function Money({
  amount,
  currency: given,
  showConverted,
  rate,
  rateDate,
  className,
  layout = "inline",
}: MoneyProps) {
  const currency = currencyOf(given);
  const { flags } = useReleaseFlags();
  const wantConverted = isCurrency(currency) && (showConverted ?? flags.fxDisplay);
  const { quote } = useFxRate(wantConverted && rate === undefined);
  const effectiveRate = rate ?? quote?.rate;
  const effectiveDate = rateDate ?? quote?.effectiveDate;

  if (!isCurrency(currency) || !wantConverted || !effectiveRate) {
    return <span className={cn("tabular-nums", className)}>{formatMoney(amount, currency)}</span>;
  }
  const { primary, secondary } = formatDual(amount, currency, effectiveRate);
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={cn(
              "tabular-nums",
              layout === "stacked"
                ? "inline-flex flex-col"
                : "inline-flex flex-wrap items-baseline gap-x-1.5",
              className,
            )}
          >
            <span>{primary}</span>
            {secondary ? <span className="text-xs text-muted-foreground">{secondary}</span> : null}
          </span>
        </TooltipTrigger>
        <TooltipContent>
          <T>{"1 USD ="}</T> {effectiveRate.toFixed(2)} <T>{"KES"}</T>
          {effectiveDate ? ` · ${effectiveDate}` : ""}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Attribution required by the free rates provider; render once near converted amounts. */
export function FxAttribution({ className }: { className?: string }) {
  return (
    <p className={cn("text-[11px] text-muted-foreground", className)}>
      <T>{"USD amounts are approximate."}</T>{" "}
      <a
        href="https://www.exchangerate-api.com"
        target="_blank"
        rel="noopener noreferrer"
        className="underline-offset-2 hover:underline"
      >
        <T>{"Rates by Exchange Rate API"}</T>
      </a>
    </p>
  );
}
