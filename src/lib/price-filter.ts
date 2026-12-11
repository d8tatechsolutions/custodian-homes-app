import { CURRENCY_CODES, convertMoney, currencyOf, type RatesPerUsd } from "@/lib/currency";
import { getRates } from "@/lib/fx-rates";

/** Today's rates for comparing prices, or null: then only the same currency compares. */
export async function ratesForFilter(): Promise<RatesPerUsd | null> {
  return (await getRates().catch(() => null))?.rates ?? null;
}

/**
 * A "max price" a visitor typed, as a Mongo condition over prices in different
 * currencies: each is compared with the limit converted to its own currency.
 * A currency without a known rate is left in rather than hidden.
 */
export async function maxPriceCondition(max: number, currency: unknown) {
  const from = currencyOf(currency);
  const rates = await ratesForFilter();
  return {
    $or: CURRENCY_CODES.map((code) => {
      const limit = convertMoney(max, from, code, rates);
      // Listings from before currencies existed are KES.
      const same = code === "KES" ? { $in: ["KES", null] } : code;
      return limit === null ? { currency: same } : { currency: same, price: { $lte: limit } };
    }),
  };
}
