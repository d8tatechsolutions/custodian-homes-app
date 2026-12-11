"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { currencyOf, formatTotals, type MoneyTotals } from "@/lib/currency";
import { isUserFacingError } from "@/lib/public-error";

/** One rent period's collection totals, as returned in `AmountSummary.byPeriod`. */
export interface AmountPeriodSummary {
  period: string;
  /** Billed and collected in the main currency; every currency in `totals`. */
  billed: number;
  collected: number;
  open: number;
  count: number;
  totals?: Record<string, { billed: number; collected: number }>;
}

/** One currency's money figures. */
export interface CurrencyFigures {
  potentialMonthlyRent: number;
  occupiedMonthlyRent: number;
  contractedRent: number;
  rentBilled: number;
  rentCollected: number;
  rentOutstanding: number;
}

/** Response payload of `GET /api/v1/amounts`. */
export interface AmountSummary {
  /** The main currency: the plain money fields are in it. */
  currency?: string;
  /** Every currency apart (client decision 2026-12-11). */
  currencies?: Record<string, CurrencyFigures>;
  potentialMonthlyRent: number;
  occupiedMonthlyRent: number;
  contractedRent: number;
  rentBilled: number;
  rentCollected: number;
  rentOutstanding: number;
  openInvoiceCount: number;
  period: string;
  byPeriod: AmountPeriodSummary[];
  unitCount: number;
  invoiceCount: number;
  occupiedUnitCount: number;
}

export interface AmountsFilters {
  /** Restrict to one property. Ignored for callers outside that scope. */
  propertyId?: string;
  /** System-admins only; every other role is scoped to its own portfolio. */
  ownerId?: string;
  /** `"YYYY-MM"`; omit for the server's current period. */
  period?: string;
}

const EMPTY_SUMMARY: AmountSummary = {
  potentialMonthlyRent: 0,
  occupiedMonthlyRent: 0,
  contractedRent: 0,
  rentBilled: 0,
  rentCollected: 0,
  rentOutstanding: 0,
  openInvoiceCount: 0,
  period: "",
  byPeriod: [],
  unitCount: 0,
  invoiceCount: 0,
  occupiedUnitCount: 0,
};

/**
 * Fetches the rent potential, occupied rent, and period collection rollup.
 * The server derives the portfolio from the session, so `ownerId` is only
 * meaningful for a system-admin impersonating a specific owner.
 */
export function useAmounts(
  filters?: AmountsFilters,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const [amounts, setAmounts] = useState<AmountSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (filters?.propertyId) params.set("propertyId", filters.propertyId);
    if (filters?.ownerId) params.set("ownerId", filters.ownerId);
    if (filters?.period) params.set("period", filters.period);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [filters?.ownerId, filters?.period, filters?.propertyId]);

  useEffect(() => {
    // Off for people who may not see amounts, so nothing is requested.
    if (!enabled) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    void reload;
    const fetchAmounts = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/v1/amounts${query}`);
        const json = (await res.json()) as Partial<AmountSummary> & { error?: string };
        if (cancelled) return;
        if (res.ok && typeof json.potentialMonthlyRent === "number") {
          setAmounts(json as AmountSummary);
          setError(null);
        } else {
          setError(json.error ?? "Failed to fetch amounts");
        }
      } catch (err) {
        if (!cancelled) setError(isUserFacingError(err) ? err.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void fetchAmounts();
    return () => {
      cancelled = true;
    };
  }, [query, reload, enabled]);

  const refetch = useCallback(() => setReload((n) => n + 1), []);

  return { amounts, loading, error, refetch };
}

/**
 * A money figure with each currency apart ("Ksh 120,000 · $2,400.00"); one
 * currency reads as before. Currencies with nothing are left out.
 */
export function moneyFigure(amounts: AmountSummary, key: keyof CurrencyFigures): string {
  const main = currencyOf(amounts.currency);
  const totals: MoneyTotals = { [main]: amounts[key] };
  for (const [code, figures] of Object.entries(amounts.currencies ?? {})) {
    if (code !== main && figures[key]) totals[currencyOf(code)] = figures[key];
  }
  return formatTotals(totals, main);
}

/** A period row's collected money, each currency apart. */
export function periodCollected(row: AmountPeriodSummary, mainCurrency?: string): string {
  const main = currencyOf(mainCurrency);
  const totals: MoneyTotals = { [main]: row.collected };
  for (const [code, t] of Object.entries(row.totals ?? {})) {
    if (code !== main && t.collected) totals[currencyOf(code)] = t.collected;
  }
  return formatTotals(totals, main);
}
