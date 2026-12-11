import mongoose from "mongoose";
import { CURRENCY_CODES, type CurrencyCode, type RatesPerUsd } from "@/lib/currency";
import { cached, invalidateCached } from "@/lib/memory-cache";
import { FxRate } from "@/models/FxRate";
import { FxSnapshot } from "@/models/FxSnapshot";

/**
 * Exchange rates for every supported currency (client decision 2026-12-11:
 * "very accurate", paid live rates, checked against a second source).
 *
 * - Primary: Open Exchange Rates when `OPENEXCHANGERATES_APP_ID` is set
 *   (hourly). Without the key the free ExchangeRate-API feed (daily) is used,
 *   so everything works now and becomes hourly once the key exists.
 * - Check: with the paid feed, the free feed is fetched too and every currency
 *   that differs by more than 2% is flagged and logged.
 * - Guard: a currency that moves more than 15% since the last snapshot is
 *   refused (the previous value is kept) — a bad feed never reaches a bill.
 * - Stored as `FxSnapshot` rows (history kept); refreshed on demand when older
 *   than the feed's interval, with a database lock so instances fetch once.
 *   A provider outage never blocks a page: the last rates are returned, stale.
 */

export const PAID_SOURCE = "openexchangerates.org";
export const FREE_SOURCE = "exchangerate-api.com";
const PAID_URL = "https://openexchangerates.org/api/latest.json";
const FREE_URL = "https://open.er-api.com/v6/latest/USD";
const FETCH_TIMEOUT_MS = 6_000;
const MAX_DEVIATION_PCT = 2;
const MAX_JUMP_PCT = 15;
const PAID_REFRESH_MS = 60 * 60_000;
const FREE_REFRESH_MS = 12 * 60 * 60_000;
const STALE_MS = 36 * 60 * 60_000;
const MEMORY_MS = 2 * 60_000;
const MEMORY_KEY = "fx:snapshot:latest";
const LOCK_MS = 60_000;

export interface RatesQuote {
  base: "USD";
  rates: RatesPerUsd;
  source: string;
  publishedAt: string;
  fetchedAt: string;
  stale: boolean;
  /** Currencies the second source disagreed on (empty when it agreed or was not used). */
  flagged: CurrencyCode[];
}

interface Feed {
  rates: RatesPerUsd;
  publishedAt: Date;
  source: string;
}

function paidKey(): string {
  return process.env.OPENEXCHANGERATES_APP_ID?.trim() ?? "";
}

export function isPaidFxConfigured(): boolean {
  return paidKey() !== "";
}

function pickRates(raw: Record<string, unknown> | undefined): RatesPerUsd {
  const out: RatesPerUsd = { USD: 1 };
  for (const code of CURRENCY_CODES) {
    const value = raw?.[code];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) out[code] = value;
  }
  return out;
}

async function getJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) {
      console.warn(`[fx] ${new URL(url).host} responded ${res.status}`);
      return null;
    }
    return (await res.json()) as Record<string, unknown>;
  } catch (error) {
    console.warn(
      `[fx] ${new URL(url).host} failed:`,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

async function fetchPaid(): Promise<Feed | null> {
  const key = paidKey();
  if (!key) return null;
  const url = `${PAID_URL}?app_id=${encodeURIComponent(key)}&symbols=${CURRENCY_CODES.join(",")}`;
  const body = await getJson(url);
  if (!body || body.base !== "USD" || typeof body.timestamp !== "number") return null;
  return {
    rates: pickRates(body.rates as Record<string, unknown>),
    publishedAt: new Date(body.timestamp * 1000),
    source: PAID_SOURCE,
  };
}

async function fetchFree(): Promise<Feed | null> {
  const body = await getJson(FREE_URL);
  if (!body || body.result !== "success" || body.base_code !== "USD") return null;
  const published =
    typeof body.time_last_update_unix === "number"
      ? new Date(body.time_last_update_unix * 1000)
      : new Date();
  return {
    rates: pickRates(body.rates as Record<string, unknown>),
    publishedAt: published,
    source: FREE_SOURCE,
  };
}

/** Percent difference per currency present in both. */
export function deviations(a: RatesPerUsd, b: RatesPerUsd): Partial<Record<CurrencyCode, number>> {
  const out: Partial<Record<CurrencyCode, number>> = {};
  for (const code of CURRENCY_CODES) {
    const x = a[code];
    const y = b[code];
    if (code === "USD" || !x || !y) continue;
    out[code] = (Math.abs(x - y) / y) * 100;
  }
  return out;
}

/**
 * Keeps only plausible moves: a currency that jumped more than 15% since the
 * previous snapshot keeps its previous value (and is reported).
 */
export function guardJumps(
  next: RatesPerUsd,
  previous: RatesPerUsd | null,
): { rates: RatesPerUsd; refused: CurrencyCode[] } {
  if (!previous) return { rates: next, refused: [] };
  const rates: RatesPerUsd = { ...next };
  const refused: CurrencyCode[] = [];
  for (const [code, pct] of Object.entries(deviations(next, previous)) as [
    CurrencyCode,
    number,
  ][]) {
    if (pct > MAX_JUMP_PCT) {
      rates[code] = previous[code];
      refused.push(code);
    }
  }
  // A currency missing from this feed keeps its last known value.
  for (const code of CURRENCY_CODES)
    if (rates[code] === undefined && previous[code]) rates[code] = previous[code];
  return { rates, refused };
}

interface StoredSnapshot {
  rates: Map<string, number> | Record<string, number>;
  source: string;
  publishedAt: Date;
  fetchedAt: Date;
  check?: { flagged?: string[] };
}

function ratesOf(doc: StoredSnapshot): RatesPerUsd {
  const raw = doc.rates instanceof Map ? Object.fromEntries(doc.rates) : doc.rates;
  return pickRates(raw);
}

function toQuote(doc: StoredSnapshot, now: Date): RatesQuote {
  return {
    base: "USD",
    rates: ratesOf(doc),
    source: doc.source,
    publishedAt: new Date(doc.publishedAt).toISOString(),
    fetchedAt: new Date(doc.fetchedAt).toISOString(),
    stale: now.getTime() - new Date(doc.fetchedAt).getTime() > STALE_MS,
    flagged: (doc.check?.flagged ?? []).filter((c): c is CurrencyCode =>
      (CURRENCY_CODES as readonly string[]).includes(c),
    ),
  };
}

async function newestStored(): Promise<StoredSnapshot | null> {
  return (await FxSnapshot.findOne().sort({ fetchedAt: -1 }).lean()) as StoredSnapshot | null;
}

/** One instance refreshes at a time (the paid plan counts requests). */
async function claimRefresh(now: Date): Promise<boolean> {
  const locks = mongoose.connection.collection<{ _id: string; until: Date }>("fxlocks");
  try {
    await locks.updateOne(
      { _id: "refresh", until: { $lt: now } },
      { $set: { until: new Date(now.getTime() + LOCK_MS) } },
      { upsert: true },
    );
    return true;
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return false;
    throw error;
  }
}

/**
 * Fetches fresh rates, checks them and stores a snapshot. Returns null when no
 * source answered (the last snapshot stays in use).
 */
export async function refreshRates(now = new Date()): Promise<RatesQuote | null> {
  const previousDoc = await newestStored();
  const previous = previousDoc ? ratesOf(previousDoc) : null;

  const paid = await fetchPaid();
  const free = await fetchFree();
  const primary = paid ?? free;
  if (!primary) return null;

  const { rates, refused } = guardJumps(primary.rates, previous);
  let flagged: CurrencyCode[] = [...refused];
  let maxDeviationPct = 0;
  let checkSource = "";
  if (paid && free) {
    checkSource = FREE_SOURCE;
    for (const [code, pct] of Object.entries(deviations(rates, free.rates)) as [
      CurrencyCode,
      number,
    ][]) {
      maxDeviationPct = Math.max(maxDeviationPct, pct);
      if (pct > MAX_DEVIATION_PCT && !flagged.includes(code)) flagged.push(code);
    }
  }
  flagged = flagged.sort();
  if (flagged.length) console.warn(`[fx] rates to check: ${flagged.join(", ")}`);

  const doc = await FxSnapshot.create({
    base: "USD",
    rates,
    source: primary.source,
    publishedAt: primary.publishedAt,
    fetchedAt: now,
    check: {
      source: checkSource,
      maxDeviationPct: Math.round(maxDeviationPct * 100) / 100,
      flagged,
    },
  });

  // The older USD/KES rows (reports, commissions) keep working.
  if (rates.KES) {
    await FxRate.updateOne(
      { base: "USD", quote: "KES", effectiveDate: primary.publishedAt.toISOString().slice(0, 10) },
      { $set: { rate: rates.KES, source: primary.source, fetchedAt: now } },
      { upsert: true },
    );
    invalidateCached("fx:usd-kes:latest");
  }
  invalidateCached(MEMORY_KEY);
  return toQuote(doc.toObject() as StoredSnapshot, now);
}

/** Current rates: fresh enough for the feed in use, refreshed when older, last known on outage. */
export async function getRates(now = new Date()): Promise<RatesQuote | null> {
  const latest = await cached(MEMORY_KEY, MEMORY_MS, newestStored);
  const interval = isPaidFxConfigured() ? PAID_REFRESH_MS : FREE_REFRESH_MS;
  const fresh = latest && now.getTime() - new Date(latest.fetchedAt).getTime() < interval;
  if (latest && fresh) return toQuote(latest, now);
  if (await claimRefresh(now).catch(() => false)) {
    const refreshed = await refreshRates(now);
    if (refreshed) return refreshed;
  }
  return latest ? toQuote(latest, now) : null;
}

/** The rates that applied at a moment: the newest snapshot published by then. */
export async function getRatesAt(at: Date, now = new Date()): Promise<RatesQuote | null> {
  const before = (await FxSnapshot.findOne({ publishedAt: { $lte: at } })
    .sort({ publishedAt: -1 })
    .lean()) as StoredSnapshot | null;
  if (before) return { ...toQuote(before, now), stale: false };
  const earliest = (await FxSnapshot.findOne()
    .sort({ publishedAt: 1 })
    .lean()) as StoredSnapshot | null;
  if (earliest) return { ...toQuote(earliest, now), stale: false };
  return getRates(now);
}
