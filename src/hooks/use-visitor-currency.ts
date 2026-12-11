"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  type CurrencyCode,
  isCurrencyCode,
  type RatesPerUsd,
  visitorCurrency,
} from "@/lib/currency";

/*
 * The currency a visitor sees prices in, next to the listed price (client
 * decision 2026-12-11). Their choice is kept in the `ch-currency` cookie
 * ("none" = only the listed price); until they choose, the country they
 * connect from decides. It only changes what is shown, never what is billed.
 */

export const CURRENCY_COOKIE = "ch-currency";
const AUTO_KEY = "ch-currency-auto";
const EVENT = "ch-currency-changed";

export type CurrencyChoice = CurrencyCode | "none" | null;

function readChoice(): CurrencyChoice {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${CURRENCY_COOKIE}=([^;]*)`));
  const value = match?.[1];
  return value === "none" || isCurrencyCode(value) ? value : null;
}

function readAuto(): string | null {
  try {
    return sessionStorage.getItem(AUTO_KEY);
  } catch {
    return null;
  }
}

/** What to convert to now, or null for "the listed price only". */
function readCurrency(): CurrencyCode | null {
  const choice = readChoice();
  if (choice) return choice === "none" ? null : choice;
  const auto = readAuto();
  return isCurrencyCode(auto) ? auto : null;
}

function changed() {
  window.dispatchEvent(new CustomEvent(EVENT));
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}

/** Saves the choice for this browser (a year) and updates every open screen. */
export function setVisitorCurrency(choice: CurrencyCode | "none"): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: a plain preference cookie, read by the client only
  document.cookie = `${CURRENCY_COOKIE}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  changed();
}

let detecting: Promise<void> | null = null;

/** Once a session: the currency of the country the visitor connects from. */
function detect() {
  if (readChoice() || readAuto() !== null) return;
  detecting ??= fetch("/api/v1/launch")
    .then(async (res) => (res.ok ? (await res.json()).data?.country : ""))
    .then((country) => {
      sessionStorage.setItem(AUTO_KEY, visitorCurrency(country) ?? "");
      changed();
    })
    .catch(() => undefined);
}

export function useVisitorCurrency(): CurrencyCode | null {
  useEffect(detect, []);
  return useSyncExternalStore(subscribe, readCurrency, () => null);
}

export interface PublicRates {
  rates: RatesPerUsd;
  source: string;
  publishedAt: string;
}

let rates: PublicRates | null = null;
let ratesPromise: Promise<void> | null = null;

function loadRates() {
  ratesPromise ??= fetch("/api/v1/fx/rates")
    .then(async (res) => {
      if (!res.ok) return;
      rates = (await res.json()).data ?? null;
      changed();
    })
    .catch(() => undefined);
}

/** Today's rates, fetched once per page load and shared; null until known. */
export function usePublicRates(enabled: boolean): PublicRates | null {
  useEffect(() => {
    if (enabled) loadRates();
  }, [enabled]);
  const value = useSyncExternalStore(
    subscribe,
    () => rates,
    () => null,
  );
  return enabled ? value : null;
}

/** Test hook. */
export function resetVisitorCurrency() {
  rates = null;
  ratesPromise = null;
  detecting = null;
}
