import { describe, expect, it } from "vitest";
import {
  addTo,
  billingCurrenciesFor,
  convertMoney,
  convertTotals,
  countryCurrency,
  crossRate,
  currencyOf,
  formatMoney,
  formatTotals,
  isBillingCurrencyFor,
  sumByCurrency,
} from "@/lib/currency";
import { HOME_COUNTRY_CODES } from "@/lib/home-countries";

const RATES = { USD: 1, KES: 129, UGX: 3700, GBP: 0.79 };

describe("currencies (client decision 2026-12-11)", () => {
  it("gives every home country a billing currency; Somalia bills in USD", () => {
    for (const code of HOME_COUNTRY_CODES) expect(countryCurrency(code)).toBeTruthy();
    expect(countryCurrency("KE")).toBe("KES");
    expect(countryCurrency("SO")).toBe("USD");
    expect(countryCurrency("UG")).toBe("UGX");
    expect(billingCurrenciesFor("UG")).toEqual(["UGX", "USD"]);
    expect(billingCurrenciesFor("US")).toEqual(["USD"]);
    expect(isBillingCurrencyFor("KE", "USD")).toBe(true);
    expect(isBillingCurrencyFor("KE", "UGX")).toBe(false);
  });

  it("reads records without a currency as KES", () => {
    expect(currencyOf(undefined)).toBe("KES");
    expect(currencyOf("XYZ")).toBe("KES");
    expect(currencyOf("USD")).toBe("USD");
  });

  it("formats like the old KES formatter, and every other currency", () => {
    expect(formatMoney(5000, "KES")).toBe("Ksh 5,000");
    expect(formatMoney(5000)).toBe("Ksh 5,000");
    expect(formatMoney(120, "USD")).toBe("$120.00");
    expect(formatMoney(450000, "UGX")).toMatch(/450,000/);
    expect(formatMoney(Number.NaN, "KES")).toBe("Ksh 0");
  });

  it("converts through USD and refuses to guess a missing rate", () => {
    expect(convertMoney(129, "KES", "USD", RATES)).toBe(1);
    expect(convertMoney(1, "USD", "UGX", RATES)).toBe(3700);
    expect(convertMoney(12900, "KES", "UGX", RATES)).toBe(370000);
    expect(convertMoney(10, "KES", "KES", null)).toBe(10);
    expect(convertMoney(10, "KES", "ZAR", RATES)).toBeNull();
    expect(crossRate("USD", "KES", RATES)).toBe(129);
    expect(crossRate("KES", "ZAR", RATES)).toBeNull();
  });

  it("keeps totals apart per currency and converts them only on request", () => {
    const totals = sumByCurrency(
      [
        { a: 1000, c: "KES" },
        { a: 500, c: undefined },
        { a: 20, c: "USD" },
      ],
      (r) => r.a,
      (r) => r.c,
    );
    expect(totals).toEqual({ KES: 1500, USD: 20 });
    expect(formatTotals(totals)).toBe("Ksh 1,500 · $20.00");
    expect(formatTotals({})).toBe("Ksh 0");
    expect(convertTotals(totals, "KES", RATES)).toBe(4080);
    expect(convertTotals({ ZAR: 5 }, "KES", RATES)).toBeNull();
    expect(addTo({}, 0.1 + 0.2, "USD")).toEqual({ USD: 0.3 });
  });
});
