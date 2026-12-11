"use client";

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
 * listed" turns conversion off. The free rates provider asks for the credit.
 */
export function CurrencyPicker({ className }: { className?: string }) {
  const t = useT();
  const mine = useVisitorCurrency();
  const quote = usePublicRates(mine !== null);
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", className)}>
      <select
        aria-label={t("Show prices in")}
        value={mine ?? "none"}
        onChange={(e) => setVisitorCurrency(e.target.value as CurrencyCode | "none")}
        className="h-9 max-w-[11rem] rounded-full border border-border bg-background px-3 text-xs font-medium text-foreground"
      >
        <option value="none">{t("Prices as listed")}</option>
        {CURRENCY_CODES.map((code) => (
          <option key={code} value={code}>
            {`${code} · ${t(CURRENCY_INFO[code].name)}`}
          </option>
        ))}
      </select>
      {quote && quote.source === "exchangerate-api.com" ? (
        <a
          href="https://www.exchangerate-api.com"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] text-muted-foreground underline-offset-2 hover:underline"
        >
          <T>{"Rates by Exchange Rate API"}</T>
        </a>
      ) : null}
    </div>
  );
}
