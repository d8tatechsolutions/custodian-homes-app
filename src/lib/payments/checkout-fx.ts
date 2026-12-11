import { type CurrencyCode, crossRate, currencyOf, isCurrencyCode, roundTo } from "@/lib/currency";
import { getRates } from "@/lib/fx-rates";
import { toMinorUnits } from "@/lib/payments/provider";

/**
 * Paying an invoice in another currency (client decision 2026-12-11):
 * - M-Pesa always charges KES: a non-KES invoice is converted at the moment's
 *   rate, shown to the tenant before paying, and frozen on the payment.
 * - Paystack charges in the invoice's currency when the merchant account
 *   takes it (`PAYSTACK_CURRENCIES`, e.g. "KES,USD"; KES when unset), and
 *   otherwise converts to KES the same way.
 *
 * The tenant confirms the amount they were shown; if the rate has moved more
 * than 1% since, nothing is charged and they see the new amount.
 */

export const CONFIRM_TOLERANCE = 0.01;

export type CheckoutProvider = "mpesa" | "paystack";

export class CheckoutFxError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}

/** The currencies the Paystack account charges in. */
export function paystackCurrencies(): CurrencyCode[] {
  const raw = process.env.PAYSTACK_CURRENCIES ?? "";
  const codes = raw
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .filter(isCurrencyCode);
  return codes.length ? [...new Set(codes)] : ["KES"];
}

export function chargeCurrencyFor(
  provider: CheckoutProvider,
  invoiceCurrency: unknown,
): CurrencyCode {
  const code = currencyOf(invoiceCurrency);
  if (provider === "mpesa") return "KES";
  return paystackCurrencies().includes(code) ? code : "KES";
}

/** Frozen on the `Payment` when the charge is in another currency. */
export interface CheckoutFx {
  invoiceCurrency: CurrencyCode;
  /** What the charge pays off, in the invoice's currency. */
  invoiceAmount: number;
  /** 1 invoice unit = rate charge units, as charged (after rounding up). */
  rate: number;
  /** The market rate it came from. */
  marketRate: number;
  source: string;
  publishedAt: string;
}

export interface ChargeQuote {
  invoiceCurrency: CurrencyCode;
  /** What is owed, in the invoice's currency. */
  owed: number;
  chargeCurrency: CurrencyCode;
  chargeAmount: number;
  chargeMinor: number;
  fx: CheckoutFx | null;
}

/**
 * What the tenant is charged for `owed` (invoice currency). Converted charges
 * are rounded up (M-Pesa to whole shillings, cards to cents) so the invoice is
 * always fully paid.
 */
export async function quoteCharge(input: {
  provider: CheckoutProvider;
  invoiceCurrency: unknown;
  owed: number;
}): Promise<ChargeQuote> {
  const invoiceCurrency = currencyOf(input.invoiceCurrency);
  const owed = roundTo(Math.max(0, input.owed), 2);
  const chargeCurrency = chargeCurrencyFor(input.provider, invoiceCurrency);
  if (chargeCurrency === invoiceCurrency) {
    return {
      invoiceCurrency,
      owed,
      chargeCurrency,
      chargeAmount: owed,
      chargeMinor: toMinorUnits(owed),
      fx: null,
    };
  }
  const quote = await getRates();
  const market =
    quote && !quote.stale ? crossRate(invoiceCurrency, chargeCurrency, quote.rates) : null;
  if (!quote || !market) {
    throw new CheckoutFxError(
      "Exchange rates are not available right now. Try again later or pay another way.",
      503,
    );
  }
  const raw = owed * market;
  // Rounding noise (e.g. 1234.0000001) must not add a whole shilling.
  const steady = Math.round(raw * 1e6) / 1e6;
  const chargeAmount =
    input.provider === "mpesa" ? Math.ceil(steady) : Math.ceil(steady * 100) / 100;
  return {
    invoiceCurrency,
    owed,
    chargeCurrency,
    chargeAmount,
    chargeMinor: toMinorUnits(chargeAmount),
    fx: {
      invoiceCurrency,
      invoiceAmount: owed,
      rate: owed > 0 ? chargeAmount / owed : market,
      marketRate: market,
      source: quote.source,
      publishedAt: quote.publishedAt,
    },
  };
}

/**
 * A converted charge needs the amount the tenant saw; it must be within 1% of
 * the charge now. Charges in the invoice's own currency need nothing.
 */
export function checkConfirmed(quote: ChargeQuote, confirmedMinor: unknown): void {
  if (!quote.fx) return;
  const seen = typeof confirmedMinor === "number" ? confirmedMinor : Number.NaN;
  if (!(seen > 0) || Math.abs(seen - quote.chargeMinor) / quote.chargeMinor > CONFIRM_TOLERANCE) {
    throw new CheckoutFxError(
      "The exchange rate has changed since you looked. Check the new amount and pay again.",
    );
  }
}

/**
 * What a received charge pays off, in the invoice's currency: the whole
 * quoted amount when the charge came in exactly, else converted back at the
 * frozen rate.
 */
export function invoiceAmountFor(
  fx: Pick<CheckoutFx, "invoiceAmount" | "rate">,
  receivedMinor: number,
  chargeMinor: number,
): number {
  if (receivedMinor === chargeMinor) return fx.invoiceAmount;
  if (!(fx.rate > 0)) return 0;
  return roundTo(receivedMinor / 100 / fx.rate, 2);
}
