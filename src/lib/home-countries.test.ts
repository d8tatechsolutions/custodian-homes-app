import { describe, expect, it } from "vitest";
import {
  HOME_COUNTRIES,
  HOME_COUNTRY_CODES,
  homeCountryCode,
  homeCountryName,
  isHomeCountry,
} from "@/lib/home-countries";
import { COUNTRIES } from "@/lib/phone";

describe("home countries (launch limit removed 2026-12-10)", () => {
  it("matches the phone country list", () => {
    expect([...HOME_COUNTRY_CODES]).toEqual(COUNTRIES.map((c) => c.code));
    expect(HOME_COUNTRIES.every((c) => c.name && c.dial)).toBe(true);
  });

  it("accepts every listed country, not only Kenya and Somalia", () => {
    for (const code of ["KE", "SO", "UG", "TZ", "GB", "US"]) expect(isHomeCountry(code)).toBe(true);
    expect(isHomeCountry("XX")).toBe(false);
    expect(isHomeCountry(undefined)).toBe(false);
  });

  it("reads older records without a country as Kenya", () => {
    expect(homeCountryCode(undefined)).toBe("KE");
    expect(homeCountryCode("UG")).toBe("UG");
    expect(homeCountryName("TZ")).toBe("Tanzania");
  });
});
