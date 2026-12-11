/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rates = vi.hoisted(() => ({ getRates: vi.fn() }));
vi.mock("@/lib/fx-rates", () => rates);

import {
  CheckoutFxError,
  chargeCurrencyFor,
  checkConfirmed,
  invoiceAmountFor,
  paystackCurrencies,
  quoteCharge,
} from "@/lib/payments/checkout-fx";

const QUOTE = {
  base: "USD",
  rates: { USD: 1, KES: 128.9, UGX: 3700 },
  source: "openexchangerates",
  publishedAt: "2026-12-11T09:00:00.000Z",
  fetchedAt: "2026-12-11T09:01:00.000Z",
  stale: false,
  flagged: [],
};

beforeEach(() => {
  rates.getRates.mockReset().mockResolvedValue(QUOTE);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("paying a bill in another currency (client decision 2026-12-11)", () => {
  it("M-Pesa charges KES; Paystack the bill's currency when the account takes it", () => {
    expect(chargeCurrencyFor("mpesa", "USD")).toBe("KES");
    expect(paystackCurrencies()).toEqual(["KES"]);
    expect(chargeCurrencyFor("paystack", "USD")).toBe("KES");
    vi.stubEnv("PAYSTACK_CURRENCIES", "KES, usd, nonsense");
    expect(paystackCurrencies()).toEqual(["KES", "USD"]);
    expect(chargeCurrencyFor("paystack", "USD")).toBe("USD");
    expect(chargeCurrencyFor("paystack", "UGX")).toBe("KES");
  });

  it("a bill in the charge currency needs no rate", async () => {
    const q = await quoteCharge({ provider: "mpesa", invoiceCurrency: undefined, owed: 25_000 });
    expect(q).toMatchObject({ chargeCurrency: "KES", chargeMinor: 2_500_000, fx: null });
    expect(rates.getRates).not.toHaveBeenCalled();
    expect(() => checkConfirmed(q, undefined)).not.toThrow();
  });

  it("converts at the current rate, rounded up so the bill is paid in full", async () => {
    const mpesa = await quoteCharge({ provider: "mpesa", invoiceCurrency: "USD", owed: 200.5 });
    // 200.5 × 128.9 = 25,844.45 → M-Pesa takes whole shillings.
    expect(mpesa).toMatchObject({ chargeCurrency: "KES", chargeAmount: 25_845 });
    expect(mpesa.fx).toMatchObject({ invoiceAmount: 200.5, marketRate: 128.9 });
    expect(mpesa.fx?.rate).toBeCloseTo(25_845 / 200.5, 8);
    const card = await quoteCharge({ provider: "paystack", invoiceCurrency: "USD", owed: 200.5 });
    expect(card.chargeAmount).toBe(25_844.45);
    // No extra shilling from floating-point noise.
    const exact = await quoteCharge({ provider: "mpesa", invoiceCurrency: "USD", owed: 100 });
    expect(exact.chargeAmount).toBe(12_890);
  });

  it("refuses without fresh rates", async () => {
    rates.getRates.mockResolvedValue({ ...QUOTE, stale: true });
    await expect(
      quoteCharge({ provider: "mpesa", invoiceCurrency: "USD", owed: 10 }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it("the tenant must confirm what they saw, within 1%", async () => {
    const q = await quoteCharge({ provider: "mpesa", invoiceCurrency: "USD", owed: 100 });
    expect(() => checkConfirmed(q, undefined)).toThrow(CheckoutFxError);
    expect(() => checkConfirmed(q, q.chargeMinor * 1.02)).toThrow(/changed/);
    expect(() => checkConfirmed(q, q.chargeMinor * 1.005)).not.toThrow();
  });

  it("converts what came in back at the frozen rate", () => {
    const fx = { invoiceAmount: 200, rate: 129 };
    expect(invoiceAmountFor(fx, 2_580_000, 2_580_000)).toBe(200);
    expect(invoiceAmountFor(fx, 1_290_000, 2_580_000)).toBe(100);
    expect(invoiceAmountFor({ invoiceAmount: 1, rate: 0 }, 100, 200)).toBe(0);
  });
});
