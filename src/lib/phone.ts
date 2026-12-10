import { isValidPhoneNumber as isValidMobileNumber } from "libphonenumber-js/mobile";

/**
 * Phone-number and identity helpers.
 *
 * Mobile and WhatsApp numbers are stored on the user document in E.164 form
 * (`+254712345678`). The UI collects them as a country dial-code plus a
 * national number, which {@link toE164} composes. Storing one canonical format
 * keeps search/notifications reliable and avoids free-text drift.
 */

export interface Country {
  code: string;
  dial: string;
  name: string;
}

/** Curated set — Kenya first so it is the default. Add more as needed. */
export const COUNTRIES: Country[] = [
  { code: "KE", dial: "+254", name: "Kenya" },
  { code: "SO", dial: "+252", name: "Somalia" },
  { code: "UG", dial: "+256", name: "Uganda" },
  { code: "TZ", dial: "+255", name: "Tanzania" },
  { code: "RW", dial: "+250", name: "Rwanda" },
  { code: "BI", dial: "+257", name: "Burundi" },
  { code: "SS", dial: "+211", name: "South Sudan" },
  { code: "ET", dial: "+251", name: "Ethiopia" },
  { code: "NG", dial: "+234", name: "Nigeria" },
  { code: "ZA", dial: "+27", name: "South Africa" },
  { code: "GB", dial: "+44", name: "United Kingdom" },
  { code: "US", dial: "+1", name: "United States" },
];

export const DEFAULT_COUNTRY = COUNTRIES[0];

const E164_PATTERN = /^\+[1-9]\d{6,14}$/;
const NATIONAL_ID_PATTERN = /^[A-Z0-9]{4,32}$/;

/** Longest dial codes first so `+254` wins over a hypothetical `+25`. */
const DIAL_CODES_BY_LENGTH = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);

export function findCountry(dial: string): Country | undefined {
  return COUNTRIES.find((country) => country.dial === dial);
}

export function isCountryDial(dial: string): boolean {
  return COUNTRIES.some((country) => country.dial === dial);
}

/** Strips everything but digits and drops a single national trunk `0`. */
export function nationalDigits(national: string): string {
  const digits = national.replace(/\D/g, "");
  return digits.replace(/^0+/, "");
}

/**
 * Composes an E.164 number from a dial code and a national number. Returns ""
 * when no national digits were supplied, so the caller can treat it as empty.
 */
export function toE164(dial: string, national: string): string {
  const digits = nationalDigits(national);
  if (!digits) return "";
  const prefix = dial.startsWith("+") ? dial : `+${dial}`;
  return `${prefix}${digits}`;
}

/**
 * The shape of a stored number only (+ and 7–15 digits). Use it to read numbers
 * already saved (sign-in lookups, profile completeness); for a number someone
 * enters or changes, use {@link isValidMobile}.
 */
export function isValidE164(value: string): boolean {
  return E164_PATTERN.test(value);
}

/**
 * A real mobile number for its country (decision 2026-12-05): checked against
 * the numbering plans Android and WhatsApp use (libphonenumber), so a Kenyan
 * number must be +254 7xx… or 1xx… with exactly 9 digits after +254. Too many
 * or too few digits and landlines are refused.
 */
export function isValidMobile(value: string): boolean {
  if (!E164_PATTERN.test(value)) return false;
  try {
    return isValidMobileNumber(value);
  } catch {
    return false;
  }
}

/**
 * Coerces a phone number that may have been stored in a legacy/free-text form
 * into E.164. Handles numbers typed with spaces/dashes, a leading trunk `0`,
 * an explicit `+`, or an international code typed without the `+`. Numbers that
 * cannot be interpreted fall back to the default country; an empty input stays
 * empty. Used by the legacy backfill (and safe to call on already-normalised
 * values, which round-trip unchanged).
 */
export function normalizeStoredPhone(value: string, defaultDial = DEFAULT_COUNTRY.dial): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  // Explicit international prefix already present.
  if (trimmed.startsWith("+")) {
    return `+${digits}`;
  }
  // International number typed without the leading "+", e.g. "254712345678".
  const match = DIAL_CODES_BY_LENGTH.find((country) => digits.startsWith(country.dial.slice(1)));
  if (match) {
    return `+${digits}`;
  }
  // Local/national number in the default (or caller-supplied) country.
  return toE164(defaultDial, digits);
}

/**
 * Splits a stored E.164 value back into its country and national number so the
 * UI can prefill the dial-code select and the number input. Returns null for an
 * empty or unrecognised value.
 */
export function parsePhone(value: string): { country: Country; national: string } | null {
  if (!value) return null;
  const match = DIAL_CODES_BY_LENGTH.find((country) => value.startsWith(country.dial));
  if (!match) return null;
  return { country: match, national: value.slice(match.dial.length) };
}

/** Human-friendly display, e.g. `+254 712 345 678`. Falls back to the raw value. */
export function formatPhone(value: string): string {
  const parsed = parsePhone(value);
  if (!parsed) return value;
  const groups = parsed.national.replace(/(\d{3})(?=\d)/g, "$1 ").trim();
  return `${parsed.country.dial} ${groups}`;
}

/** Uppercases and strips separators so `12-345-678` and `12345678` compare equal. */
export function normalizeNationalId(value: string): string {
  return value.trim().replace(/[\s-]/g, "").toUpperCase();
}

export function isValidNationalId(value: string): boolean {
  return NATIONAL_ID_PATTERN.test(value);
}
