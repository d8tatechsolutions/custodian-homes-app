"use client";

import { createContext, type ReactNode, useContext } from "react";
import { type CurrencyCode, currencyOf } from "@/lib/currency";

const ScopeCurrency = createContext<CurrencyCode>("KES");

/**
 * The currency of what is on screen (a property's page or dialog), so nested
 * forms, tables and dialogs show its amounts and labels without passing it
 * down by hand. Outside any scope: KES.
 */
export function CurrencyScope({ currency, children }: { currency: unknown; children: ReactNode }) {
  return <ScopeCurrency.Provider value={currencyOf(currency)}>{children}</ScopeCurrency.Provider>;
}

export function useScopeCurrency(): CurrencyCode {
  return useContext(ScopeCurrency);
}
