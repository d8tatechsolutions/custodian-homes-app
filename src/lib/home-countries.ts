import { COUNTRIES } from "@/lib/phone";

/**
 * Countries a home, a home for sale, a broker listing or a project can be in.
 *
 * The Kenya and Somalia launch limit (decision 2026-12-10) was removed the same
 * day: business accounts sign up with a mobile from any country, and homes can
 * be in any country of the phone list (`COUNTRIES` in `lib/phone`). This list
 * must hold the same codes, in the same order (a test checks).
 */
export const HOME_COUNTRY_CODES = [
  "KE",
  "SO",
  "UG",
  "TZ",
  "RW",
  "BI",
  "SS",
  "ET",
  "NG",
  "ZA",
  "GB",
  "US",
] as const;

export type HomeCountryCode = (typeof HOME_COUNTRY_CODES)[number];

export const DEFAULT_HOME_COUNTRY: HomeCountryCode = "KE";

export function isHomeCountry(code: unknown): code is HomeCountryCode {
  return typeof code === "string" && (HOME_COUNTRY_CODES as readonly string[]).includes(code);
}

/** A stored country, or Kenya for older records without one. */
export function homeCountryCode(value: unknown): HomeCountryCode {
  return isHomeCountry(value) ? value : DEFAULT_HOME_COUNTRY;
}

/** The countries to offer in a picker: code and English name (translate with `t`). */
export const HOME_COUNTRIES = HOME_COUNTRY_CODES.map((code) => ({
  code,
  name: COUNTRIES.find((c) => c.code === code)?.name ?? code,
  dial: COUNTRIES.find((c) => c.code === code)?.dial ?? "",
}));

export function homeCountryName(code: string): string {
  return HOME_COUNTRIES.find((c) => c.code === code)?.name ?? "";
}
