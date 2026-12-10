"use client";

import type { PaymentQuote } from "@/hooks/use-my-invoices";
import { formatMoney } from "@/lib/currency";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

function rateText(rate: number): string {
  return rate >= 1 ? rate.toFixed(2) : rate.toPrecision(4);
}

/**
 * Shown before paying a bill in another currency (client decision
 * 2026-12-11): what will be charged, and the rate, which is then frozen on
 * the receipt.
 */
export function ConversionNote({ quote }: { quote: PaymentQuote | null }) {
  const t = useT();
  if (!quote?.fx) return null;
  const time = formatDateTime(quote.fx.publishedAt);
  return (
    <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
      <p className="font-medium">
        {t("You will pay {charge} for {owed}.", {
          charge: formatMoney(quote.chargeAmount, quote.chargeCurrency),
          owed: formatMoney(quote.owed, quote.invoiceCurrency),
        })}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {t("Rate: 1 {from} = {rate} {to}, as of {time}. It stays fixed on your receipt.", {
          from: quote.invoiceCurrency,
          rate: rateText(quote.fx.marketRate),
          to: quote.chargeCurrency,
          time,
        })}
      </p>
    </div>
  );
}
