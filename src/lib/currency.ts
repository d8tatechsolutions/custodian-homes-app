/**
 * Currencies (client decision 2026-12-11). Pure and safe to import anywhere.
 *
 * - A property bills in its country's currency by default; the owner may pick
 *   USD instead (`billingCurrenciesFor`). Records made before currencies existed
 *   carry no currency and are KES (`currencyOf`).
 * - Amounts are stored in major units (shillings, dollars) as before.
 * - Rates are "units per 1 USD" (`RatesPerUsd`); conversion goes through USD.
 */

export const CURRENCY_CODES = [
  "KES",
  "USD",
  "UGX",
  "TZS",
  "RWF",
  "BIF",
  "SSP",
  "ETB",
  "NGN",
  "ZAR",
  "GBP",
  "SOS",
  "EUR",
] as const;

export type CurrencyCode = (typeof CURRENCY_CODES)[number];

export const DEFAULT_CURRENCY: CurrencyCode = "KES";

interface CurrencyInfo {
  /** Decimals shown on screen (stored amounts keep their own precision). */
  shown: number;
  locale: string;
  name: string;
}

export const CURRENCY_INFO: Record<CurrencyCode, CurrencyInfo> = {
  KES: { shown: 0, locale: "en-KE", name: "Kenyan shilling" },
  USD: { shown: 2, locale: "en-US", name: "US dollar" },
  UGX: { shown: 0, locale: "en-UG", name: "Ugandan shilling" },
  TZS: { shown: 0, locale: "en-TZ", name: "Tanzanian shilling" },
  RWF: { shown: 0, locale: "en-RW", name: "Rwandan franc" },
  BIF: { shown: 0, locale: "en-BI", name: "Burundian franc" },
  SSP: { shown: 2, locale: "en-SS", name: "South Sudanese pound" },
  ETB: { shown: 2, locale: "en-ET", name: "Ethiopian birr" },
  NGN: { shown: 2, locale: "en-NG", name: "Nigerian naira" },
  ZAR: { shown: 2, locale: "en-ZA", name: "South African rand" },
  GBP: { shown: 2, locale: "en-GB", name: "British pound" },
  SOS: { shown: 0, locale: "so-SO", name: "Somali shilling" },
  EUR: { shown: 2, locale: "en-IE", name: "Euro" },
};

/** The currency a home in each country bills in by default (Somalia rents in USD). */
export const COUNTRY_CURRENCY: Record<string, CurrencyCode> = {
  KE: "KES",
  SO: "USD",
  UG: "UGX",
  TZ: "TZS",
  RW: "RWF",
  BI: "BIF",
  SS: "SSP",
  ET: "ETB",
  NG: "NGN",
  ZA: "ZAR",
  GB: "GBP",
  US: "USD",
};

const EURO_COUNTRIES = "AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ");

/**
 * The currency to show a visitor from this country; USD where we don't list
 * their own, null when the country is unknown.
 */
export function visitorCurrency(country: unknown): CurrencyCode | null {
  if (typeof country !== "string" || !/^[A-Z]{2}$/.test(country)) return null;
  if (EURO_COUNTRIES.includes(country)) return "EUR";
  return COUNTRY_CURRENCY[country] ?? "USD";
}

/** Rounds a worked-out charge (a commission, a late fee) to what the currency uses. */
export function roundFor(currency: unknown, value: number): number {
  return roundTo(value, CURRENCY_INFO[currencyOf(currency)].shown);
}

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === "string" && (CURRENCY_CODES as readonly string[]).includes(value);
}

/** A stored currency, or KES for records made before currencies existed. */
export function currencyOf(value: unknown): CurrencyCode {
  return isCurrencyCode(value) ? value : DEFAULT_CURRENCY;
}

/** A Mongo filter for records in one currency (a missing currency is KES). */
export function currencyFilter(currency: unknown) {
  const code = currencyOf(currency);
  return code === DEFAULT_CURRENCY ? { currency: { $in: [code, null] } } : { currency: code };
}

export function countryCurrency(country: unknown): CurrencyCode {
  return (typeof country === "string" && COUNTRY_CURRENCY[country]) || DEFAULT_CURRENCY;
}

/** What a property in this country may bill in: its own currency, or USD. */
export function billingCurrenciesFor(country: unknown): CurrencyCode[] {
  return [...new Set<CurrencyCode>([countryCurrency(country), "USD"])];
}

/**
 * The currency a listing or property is priced in: the one asked for when the
 * country allows it (its own currency or USD), the country's by default, and
 * null when the country does not allow the one asked for.
 */
export function pickCurrencyFor(country: unknown, requested?: unknown): CurrencyCode | null {
  if (requested === undefined || requested === null || requested === "") {
    return countryCurrency(country);
  }
  return isBillingCurrencyFor(country, requested) ? currencyOf(requested) : null;
}

export function isBillingCurrencyFor(country: unknown, currency: unknown): boolean {
  return isCurrencyCode(currency) && billingCurrenciesFor(country).includes(currency);
}

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: CurrencyCode, decimals: number): Intl.NumberFormat {
  const key = `${currency}:${decimals}`;
  let f = formatters.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(CURRENCY_INFO[currency].locale, {
        style: "currency",
        currency,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
    } catch {
      f = new Intl.NumberFormat("en", {
        style: "currency",
        currency,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
    }
    formatters.set(key, f);
  }
  return f;
}

/**
 * A label or message written with "KES" (e.g. a translated "Amount (KES)" or
 * "KES {amount} is due"), in another currency: the code is swapped after
 * translating, so the dictionaries keep one key. A test checks every
 * translation of such a key still contains "KES".
 */
export function inCurrency(text: string, currency: unknown): string {
  const code = currencyOf(currency);
  return code === DEFAULT_CURRENCY ? text : text.replace(/\bKES\b/g, code);
}

/**
 * `"Ksh 5,000"`, `"$120.00"`, `"USh 450,000"`. Non-breaking spaces become plain
 * spaces so money text stays searchable and comparable (as `formatKES` did).
 */
export function formatMoney(
  amount: number,
  currency: unknown = DEFAULT_CURRENCY,
  options: { decimals?: number } = {},
): string {
  const code = currencyOf(currency);
  const value = Number.isFinite(amount) ? amount : 0;
  const decimals = options.decimals ?? CURRENCY_INFO[code].shown;
  return formatter(code, decimals).format(value).replace(/[  ]/g, " ");
}

/** `"KES 1,500"`, `"USD 1,500"`: the code and the plain number, for notices and emails. */
export function codeAmount(amount: number, currency: unknown): string {
  return `${currencyOf(currency)} ${amount.toLocaleString("en-KE")}`;
}

/** Units of each currency per 1 USD (USD itself is 1). */
export type RatesPerUsd = Partial<Record<CurrencyCode, number>>;

export function roundTo(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * f) / f;
}

/**
 * Converts through USD with the given rates. Returns null when a rate is
 * missing, so callers never show a made-up amount. Rounded to cents.
 */
export function convertMoney(
  amount: number,
  from: unknown,
  to: unknown,
  rates: RatesPerUsd | null | undefined,
): number | null {
  const a = currencyOf(from);
  const b = currencyOf(to);
  if (!Number.isFinite(amount)) return null;
  if (a === b) return roundTo(amount, 2);
  const ra = a === "USD" ? 1 : rates?.[a];
  const rb = b === "USD" ? 1 : rates?.[b];
  if (!ra || !rb || !(ra > 0) || !(rb > 0)) return null;
  return roundTo((amount / ra) * rb, 2);
}

/** The rate "1 from = x to", or null when unknown. */
export function crossRate(from: unknown, to: unknown, rates: RatesPerUsd | null | undefined) {
  const a = currencyOf(from);
  const b = currencyOf(to);
  if (a === b) return 1;
  const ra = a === "USD" ? 1 : rates?.[a];
  const rb = b === "USD" ? 1 : rates?.[b];
  if (!ra || !rb) return null;
  return rb / ra;
}

/** Totals kept apart per currency (client decision 2026-12-11: never mixed). */
export type MoneyTotals = Partial<Record<CurrencyCode, number>>;

export function addTo(totals: MoneyTotals, amount: number, currency: unknown): MoneyTotals {
  const code = currencyOf(currency);
  totals[code] = roundTo((totals[code] ?? 0) + (Number.isFinite(amount) ? amount : 0), 2);
  return totals;
}

export function sumByCurrency<T>(
  rows: T[],
  amount: (row: T) => number,
  currency: (row: T) => unknown,
): MoneyTotals {
  const totals: MoneyTotals = {};
  for (const row of rows) addTo(totals, amount(row), currency(row));
  return totals;
}

/** `"Ksh 120,000 · $2,400.00"`, KES first then the rest in list order; "Ksh 0" when empty. */
export function formatTotals(totals: MoneyTotals, fallback: CurrencyCode = DEFAULT_CURRENCY) {
  const parts = CURRENCY_CODES.filter((c) => totals[c] !== undefined).map((c) =>
    formatMoney(totals[c] as number, c),
  );
  return parts.length ? parts.join(" · ") : formatMoney(0, fallback);
}

/** The same as plain text for notices: `"KES 120,000 · USD 2,400"`. */
export function codeTotals(totals: MoneyTotals): string {
  return CURRENCY_CODES.filter((c) => totals[c] !== undefined)
    .map((c) => codeAmount(totals[c] as number, c))
    .join(" · ");
}

/** One approximate total in `to`, or null when any rate is missing. */
export function convertTotals(
  totals: MoneyTotals,
  to: unknown,
  rates: RatesPerUsd | null | undefined,
): number | null {
  let sum = 0;
  for (const code of CURRENCY_CODES) {
    const value = totals[code];
    if (value === undefined) continue;
    const converted = convertMoney(value, code, to, rates);
    if (converted === null) return null;
    sum += converted;
  }
  return roundTo(sum, 2);
}
