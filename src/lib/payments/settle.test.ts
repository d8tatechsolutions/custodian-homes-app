/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeInvoice, makeObjectId, makePayment } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/notifications", () => ({
  notifyInvoicePaid: vi.fn().mockResolvedValue(true),
  notifyUser: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/commission", () => ({
  accrueCommissionForSettledInvoice: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/audit-records", () => ({
  recordInvoiceAudit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/Payment", () => ({ Payment: getModelStubs().payment }));
vi.mock("@/models/InvoicePayment", () => ({
  InvoicePayment: getModelStubs().invoicePayment,
  TenantCredit: getModelStubs().tenantCredit,
}));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/PaymentSplit", () => ({ PaymentSplit: getModelStubs().paymentSplit }));

import { accrueCommissionForSettledInvoice } from "@/lib/commission";
import { notifyInvoicePaid, notifyUser } from "@/lib/notifications";
import { applyProviderPayment } from "@/lib/payments/settle";

const {
  payment: paymentStub,
  invoice: invoiceStub,
  lease: leaseStub,
  invoicePayment: ledger,
  tenantCredit: credit,
  paymentSplit: paymentSplitStub,
} = getModelStubs();

const INVOICE_ID = makeObjectId("invoice");
const PAYMENT_ID = makeObjectId("payment");
const TENANT_A = makeObjectId("tenant-a");

const input = {
  provider: "paystack" as const,
  providerReference: "KY-abc123-1a2b3c4d",
  amountMinor: 2_500_000,
  currency: "KES",
  channel: "card",
  paidAt: new Date("2026-09-20T12:00:00.000Z"),
  source: "webhook" as const,
};

const paymentDoc = (over: Record<string, unknown> = {}) =>
  makePayment({
    _id: PAYMENT_ID,
    invoiceId: INVOICE_ID,
    tenantId: TENANT_A,
    status: "pending",
    ...over,
  });

const invoice = (over: Record<string, unknown> = {}) =>
  makeInvoice({
    _id: INVOICE_ID,
    tenantId: TENANT_A,
    status: "pending",
    amountDue: 25_000,
    amountPaid: 0,
    leaseId: "",
    ...over,
  });

beforeEach(() => {
  resetModelStubs();
  vi.mocked(notifyInvoicePaid).mockClear();
  vi.mocked(notifyUser).mockClear();
  vi.mocked(accrueCommissionForSettledInvoice).mockClear();
  paymentStub.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("applyProviderPayment (decision PAY-1, 2026-12-03)", () => {
  it("classifies an unknown reference without touching anything", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(null));
    expect((await applyProviderPayment(input)).outcome).toBe("unknown-reference");
    expect(ledger.create).not.toHaveBeenCalled();
  });

  it("a callback for a payment already settled records nothing new", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc({ status: "success" })));
    invoiceStub.findById.mockReturnValue(
      buildQuery(invoice({ status: "paid", amountPaid: 25_000 })),
    );
    expect((await applyProviderPayment(input)).outcome).toBe("already-settled");
    expect(ledger.create).not.toHaveBeenCalled();
    expect(credit.create).not.toHaveBeenCalled();
  });

  it("the exact balance settles the invoice, records a receipt and notifies once", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(invoice()));
    const paid = invoice({ status: "paid", amountPaid: 25_000 });
    invoiceStub.findOneAndUpdate.mockReturnValue(buildQuery(paid));

    expect((await applyProviderPayment(input)).outcome).toBe("settled");

    const [filter, update] = invoiceStub.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual(expect.objectContaining({ _id: INVOICE_ID, amountPaid: 0 }));
    expect(update.$set).toEqual(
      expect.objectContaining({ status: "paid", amountPaid: 25_000, method: "Card" }),
    );
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 25_000,
        source: "paystack",
        providerPaymentId: String(PAYMENT_ID),
      }),
    );
    // Claimed first, then cleared once the exact balance was applied.
    expect(ledger.updateOne).toHaveBeenCalledWith(
      { _id: "ledger-1" },
      { $set: { needsReview: false, reviewNote: "" } },
    );
    expect(paymentStub.updateOne).toHaveBeenCalledWith(
      { _id: PAYMENT_ID },
      expect.objectContaining({ $set: expect.objectContaining({ status: "success" }) }),
    );
    expect(notifyInvoicePaid).toHaveBeenCalledTimes(1);
    expect(accrueCommissionForSettledInvoice).toHaveBeenCalledTimes(1);
  });

  it("less than owed is a part payment, flagged for the owner", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(invoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery(invoice({ status: "pending", amountPaid: 10_000 })),
    );

    const result = await applyProviderPayment({ ...input, amountMinor: 1_000_000 });

    expect(result.outcome).toBe("amount-mismatch");
    const [, update] = invoiceStub.findOneAndUpdate.mock.calls[0];
    expect(update.$set.amountPaid).toBe(10_000);
    expect(update.$set.status).toBe("pending");
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 10_000, needsReview: true }),
    );
    expect(credit.create).not.toHaveBeenCalled();
    expect(notifyUser).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ type: "invoice:payment-review" }),
    );
    expect(notifyInvoicePaid).not.toHaveBeenCalled();
  });

  it("more than owed settles it and keeps the rest as the tenant's credit", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(invoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery(invoice({ status: "paid", amountPaid: 25_000 })),
    );

    await applyProviderPayment({ ...input, amountMinor: 3_000_000 });

    expect(credit.create).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: TENANT_A, kind: "overpayment", amount: 5_000 }),
    );
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 30_000, needsReview: true }),
    );
  });

  it("money on a void invoice becomes credit; the invoice is not touched", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(invoice({ status: "void" })));
    expect((await applyProviderPayment(input)).outcome).toBe("invoice-voided");
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
    expect(credit.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 25_000 }));
  });

  it("the same provider payment is recorded once, however often it calls back", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(invoice()));
    ledger.exists.mockResolvedValue({ _id: "ledger-1" });
    expect((await applyProviderPayment(input)).outcome).toBe("already-settled");
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("two deliveries of the same payment at once: only the one that claims it applies it", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(invoice()));
    ledger.create.mockRejectedValue(Object.assign(new Error("dup"), { code: 11000 }));
    expect((await applyProviderPayment(input)).outcome).toBe("already-settled");
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
    expect(credit.create).not.toHaveBeenCalled();
  });

  it("a staff entry landing at the same moment: read again and apply what is left", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById
      .mockReturnValueOnce(buildQuery(invoice()))
      .mockReturnValueOnce(buildQuery(invoice({ amountPaid: 5_000 })));
    invoiceStub.findOneAndUpdate
      .mockReturnValueOnce(buildQuery(null))
      .mockReturnValueOnce(buildQuery(invoice({ status: "paid", amountPaid: 25_000 })));

    await applyProviderPayment(input);

    const [secondFilter, secondUpdate] = invoiceStub.findOneAndUpdate.mock.calls[1];
    expect(secondFilter).toEqual(expect.objectContaining({ amountPaid: 5_000 }));
    expect(secondUpdate.$set.amountPaid).toBe(25_000);
    // 25,000 paid against 20,000 left: 5,000 is kept as credit, never lost.
    expect(credit.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 5_000 }));
  });

  it("if it still can't be applied, all of it becomes credit, flagged", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(invoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(buildQuery(null));
    await applyProviderPayment(input);
    expect(invoiceStub.findOneAndUpdate).toHaveBeenCalledTimes(3);
    expect(credit.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 25_000 }));
    expect(ledger.updateOne).toHaveBeenCalledWith(
      { _id: "ledger-1" },
      { $set: expect.objectContaining({ needsReview: true }) },
    );
  });

  it("records how a settled payment splits between rent and service charge", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById.mockReturnValue(
      buildQuery(invoice({ leaseId: "lease-1", rentAmount: 20_000, serviceChargeAmount: 5_000 })),
    );
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery(invoice({ status: "paid", amountPaid: 25_000 })),
    );
    leaseStub.findById.mockReturnValue(buildQuery({ unitId: "unit-1" }));

    await applyProviderPayment(input);

    expect(paymentSplitStub.create).toHaveBeenCalledWith(
      expect.objectContaining({ rentMinor: 2_000_000, serviceChargeMinor: 500_000 }),
    );
  });

  it("a split recording failure never blocks settlement", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(invoice({ leaseId: "lease-1" })));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery(invoice({ status: "paid", amountPaid: 25_000 })),
    );
    leaseStub.findById.mockImplementation(() => {
      throw new Error("db down");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((await applyProviderPayment(input)).outcome).toBe("settled");
    warn.mockRestore();
  });
});

describe("paying in another currency (client decision 2026-12-11)", () => {
  // A USD 200 bill paid by M-Pesa: KES 25,800 charged at 129, frozen.
  const fx = {
    invoiceCurrency: "USD",
    invoiceAmount: 200,
    rate: 129,
    marketRate: 128.9,
    source: "openexchangerates",
    publishedAt: "2026-12-11T09:00:00.000Z",
  };
  const usdInvoice = (over: Record<string, unknown> = {}) =>
    invoice({ currency: "USD", amountDue: 200, ...over });
  const mpesa = { ...input, provider: "mpesa" as const, channel: "mpesa", amountMinor: 2_580_000 };

  it("the charge as quoted pays the bill in its own currency, with the rate frozen", async () => {
    paymentStub.findOne.mockReturnValue(
      buildQuery(paymentDoc({ provider: "mpesa", amountMinor: 2_580_000, fx })),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(usdInvoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery(usdInvoice({ status: "paid", amountPaid: 200 })),
    );

    expect((await applyProviderPayment(mpesa)).outcome).toBe("settled");
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 200,
        currency: "USD",
        fx: expect.objectContaining({ paidCurrency: "KES", paidAmount: 25_800, rate: 129 }),
      }),
    );
  });

  it("a different amount converts back at the frozen rate and is flagged", async () => {
    paymentStub.findOne.mockReturnValue(
      buildQuery(paymentDoc({ provider: "mpesa", amountMinor: 2_580_000, fx })),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(usdInvoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(buildQuery(usdInvoice({ amountPaid: 100 })));

    const outcome = await applyProviderPayment({ ...mpesa, amountMinor: 1_290_000 });
    expect(outcome.outcome).toBe("amount-mismatch");
    expect(ledger.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 100 }));
  });

  it("money in a currency other than the one charged is never applied automatically", async () => {
    paymentStub.findOne.mockReturnValue(buildQuery(paymentDoc({ currency: "USD" })));
    invoiceStub.findById.mockReturnValue(buildQuery(usdInvoice()));

    const outcome = await applyProviderPayment({ ...input, amountMinor: 20_000, currency: "KES" });
    expect(outcome.outcome).toBe("amount-mismatch");
    expect(ledger.create).not.toHaveBeenCalled();
    expect(paymentStub.updateOne).toHaveBeenCalledWith(
      { _id: PAYMENT_ID },
      expect.objectContaining({ $push: { notes: expect.stringContaining("Currency mismatch") } }),
    );
  });
});
