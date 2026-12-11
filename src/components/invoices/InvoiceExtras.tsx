"use client";

import { formatMoney } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import type { Invoice } from "@/types/invoicing";

/** What each extra line is called, by kind (the stored label is English). */
export const LINE_WORD: Record<string, string> = {
  late_fee: "Late fee",
  water: "Water",
  brought_forward: "Brought forward",
  other: "Other",
};

/**
 * The parts of an invoice beyond rent and service charge (decisions
 * 2026-12-03): the late fee and water (in the amount due), a part month
 * charged by the day, and what was still unpaid from earlier months (shown
 * only; those invoices are paid on their own). Renders nothing when there
 * are none.
 */
export function InvoiceExtras({
  invoice,
  className = "text-[11px] text-muted-foreground",
}: {
  invoice: Pick<Invoice, "lines" | "partMonth" | "broughtForward" | "currency">;
  className?: string;
}) {
  const t = useT();
  const lines = invoice.lines ?? [];
  const part = invoice.partMonth;
  const forward = invoice.broughtForward ?? 0;
  if (lines.length === 0 && !part && forward <= 0) return null;
  return (
    <div className={`mt-1 space-y-0.5 font-normal ${className}`}>
      {lines.map((line, i) => (
        <div key={`${line.kind}-${i}`}>
          {t(LINE_WORD[line.kind] ?? line.label)} {formatMoney(line.amount, invoice.currency)}
        </div>
      ))}
      {part ? (
        <div>
          {t("Part month: {days} of {total} days", {
            days: String(part.days),
            total: String(part.ofDays),
          })}
        </div>
      ) : null}
      {forward > 0 ? (
        <div>
          {t("Still unpaid from earlier months: {amount}", {
            amount: formatMoney(forward, invoice.currency),
          })}
        </div>
      ) : null}
    </div>
  );
}
