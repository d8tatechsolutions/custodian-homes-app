"use client";

import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

interface Row {
  id: string;
  invoiceId: string;
  amount: number;
  currency?: string;
  method: string;
  reference: string;
  paidOn: string;
  status: string;
  reviewNote: string;
}

/**
 * Payments the owner or manager should look at (decisions PAY-1, PAY-2):
 * cash a caretaker recorded, and online amounts that did not match. Each opens
 * from its invoice's Payments. Hidden when there are none.
 */
export function PaymentsToReview({
  refreshKey,
  onOpenInvoice,
}: {
  refreshKey: number;
  onOpenInvoice: (invoiceId: string) => void;
}) {
  const t = useT();
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    let ignore = false;
    // Read so a new payment (refreshKey changes) loads the list again.
    void refreshKey;
    fetch("/api/v1/invoice-payments/review", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((json) => !ignore && setRows(Array.isArray(json.data) ? json.data : []))
      .catch(() => undefined);
    return () => {
      ignore = true;
    };
  }, [refreshKey]);
  if (rows.length === 0) return null;
  return (
    <section
      className="rounded-2xl border border-warning/40 bg-warning/5 p-5"
      aria-label={t("Payments to review")}
    >
      <h2 className="mb-3 flex items-center gap-2 font-display text-lg">
        <AlertTriangle className="h-4 w-4 text-warning" />
        <T>{"Payments to review"}</T>
      </h2>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              onClick={() => onOpenInvoice(row.invoiceId)}
              className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-left text-sm hover:bg-muted/50"
            >
              <span>
                <span className="font-medium tabular-nums">
                  {formatMoney(row.amount, row.currency)}
                </span>{" "}
                · {t(row.method)} · {formatDate(row.paidOn)}
                {row.reference ? ` · ${row.reference}` : ""}
              </span>
              <span className="text-xs text-muted-foreground">
                {row.status === "pending_confirmation"
                  ? t("Cash to confirm")
                  : row.reviewNote || t("Amount did not match")}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
