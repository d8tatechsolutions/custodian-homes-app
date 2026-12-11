"use client";

import { ChevronDown } from "lucide-react";
import { T } from "@/components/i18n/T";
import {
  setVisitorCurrency,
  usePublicRates,
  useVisitorCurrency,
} from "@/hooks/use-visitor-currency";
import { CURRENCY_CODES, CURRENCY_INFO, type CurrencyCode } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/**
 * The currency a visitor sees prices in, beside the language switch. "As
 * listed" turns conversion off.
 */
export function CurrencyPicker({ className }: { className?: string }) {
  const t = useT();
  const mine = useVisitorCurrency();
  return (
    // The pill is as wide as the words in it; the real list lies over it, unseen,
    // so phones still open their own picker.
    <span
      className={cn(
        "relative inline-flex h-[2.375rem] items-center gap-1.5 rounded-full border border-border bg-background pl-4 pr-3 text-xs font-medium text-muted-foreground transition-colors focus-within:border-primary focus-within:ring-1 focus-within:ring-primary hover:text-foreground",
        className,
      )}
    >
      <span aria-hidden="true" className="whitespace-nowrap">
        {mine ?? t("Prices as listed")}
      </span>
      <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <select
        aria-label={t("Show prices in")}
        value={mine ?? "none"}
        onChange={(e) => setVisitorCurrency(e.target.value as CurrencyCode | "none")}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full bg-background text-base text-foreground opacity-0"
      >
        <option value="none">{t("Prices as listed")}</option>
        {CURRENCY_CODES.map((code) => (
          <option key={code} value={code}>
            {`${code} · ${t(CURRENCY_INFO[code].name)}`}
          </option>
        ))}
      </select>
    </span>
  );
}

/** The free rates provider asks for this credit while its rates are in use. */
export function RatesCredit() {
  const mine = useVisitorCurrency();
  const quote = usePublicRates(mine !== null);
  if (quote?.source !== "exchangerate-api.com") return null;
  return (
    <a
      href="https://www.exchangerate-api.com"
      target="_blank"
      rel="noopener noreferrer"
      className="text-[11px] text-muted-foreground underline-offset-2 hover:underline"
    >
      <T>{"Rates by Exchange Rate API"}</T>
    </a>
  );
}
