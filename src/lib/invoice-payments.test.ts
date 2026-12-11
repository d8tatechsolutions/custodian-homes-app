/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({
  notifyInvoicePaid: vi.fn().mockResolvedValue(true),
  notifyUser: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/commission", () => ({
  accrueCommissionForSettledInvoice: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/InvoicePayment", () => ({
  InvoicePayment: getModelStubs().invoicePayment,
  TenantCredit: getModelStubs().tenantCredit,
}));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));

import {
  applyCreditToInvoice,
  checkPaymentDate,
  confirmPendingPayment,
  creditHistory,
  currencyFilter,
  invoiceHasPayments,
  payOpenInvoicesFrom,
  recordManualPayment,
  recordRefund,
  reversePayment,
} from "@/lib/invoice-payments";
import { notifyInvoicePaid, notifyUser } from "@/lib/notifications";

const { invoice: invoiceStub, invoicePayment: ledger, tenantCredit } = getModelStubs();

const invoice = (over: Record<string, unknown> = {}) => ({
  _id: "inv-1",
  invoiceNumber: "INV-0042",
  status: "pending",
  amountDue: 20_000,
  amountPaid: 0,
  tenantId: "t1",
  propertyId: "p1",
  ownerId: "o1",
  issuedAt: new Date("2026-11-01T08:00:00Z"),
  ...over,
});
const owner = { userId: "o1", role: "admin" };
const caretaker = { userId: "c1", role: "caretaker" };

beforeEach(() => {
  resetModelStubs();
  vi.mocked(notifyInvoicePaid).mockClear();
  vi.mocked(notifyUser).mockClear();
});

describe("dates (decision PAY-3, 2026-12-03)", () => {
  const now = new Date("2026-11-20T12:00:00Z");
  it("not before the day the invoice was issued", () => {
    expect(checkPaymentDate(invoice(), new Date("2026-10-31T23:00:00Z"), now)).toMatch(
      /before the invoice/,
    );
    expect(checkPaymentDate(invoice(), new Date("2026-11-01T00:00:00Z"), now)).toBeNull();
  });
  it("not in the future", () => {
    expect(checkPaymentDate(invoice(), new Date("2026-11-21T12:00:00Z"), now)).toMatch(/future/);
  });
});

describe("recording a payment (PAY-2, PAY-4)", () => {
  it("cash needs the receipt number", async () => {
    await expect(
      recordManualPayment({ invoice: invoice(), actor: owner, amount: 5_000, method: "Cash" }),
    ).rejects.toThrow(/receipt number/);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("each payment is its own record with a receipt number, and the invoice total moves", async () => {
    ledger.countDocuments.mockResolvedValue(1);
    invoiceStub.findOneAndUpdate.mockReturnValue(buildQuery(invoice({ amountPaid: 5_000 })));
    const result = await recordManualPayment({
      invoice: invoice(),
      actor: owner,
      amount: 5_000,
      method: "Cash",
      reference: "R-77",
    });
    expect(result.pendingConfirmation).toBe(false);
    expect(invoiceStub.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: "inv-1", amountPaid: 0 }),
      { $set: expect.objectContaining({ amountPaid: 5_000, status: "pending" }) },
      expect.anything(),
    );
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 5_000, receiptNumber: "INV-0042-R2", status: "recorded" }),
    );
  });

  it("a caretaker's cash waits for the owner or manager and does not count yet", async () => {
    const result = await recordManualPayment({
      invoice: invoice(),
      actor: caretaker,
      amount: 5_000,
      method: "Cash",
      reference: "R-78",
    });
    expect(result.pendingConfirmation).toBe(true);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: "pending_confirmation" }),
    );
    expect(notifyUser).toHaveBeenCalledWith(
      "o1",
      expect.objectContaining({ type: "invoice:payment-review" }),
    );
  });

  it("never more than what is owed", async () => {
    await expect(
      recordManualPayment({
        invoice: invoice(),
        actor: owner,
        amount: 20_001,
        method: "M-Pesa",
        reference: "X",
      }),
    ).rejects.toThrow(/exceeds/);
  });
});

describe("confirming and reversing (PAY-2, PAY-6)", () => {
  const pendingEntry = {
    _id: "pay-1",
    invoiceId: "inv-1",
    amount: 5_000,
    status: "pending_confirmation",
    method: "Cash",
    paidOn: new Date("2026-11-05T00:00:00Z"),
    recordedByUserId: "c1",
  };

  it("a caretaker can't confirm cash", async () => {
    await expect(confirmPendingPayment("pay-1", caretaker)).rejects.toThrow(/owner or manager/);
  });

  it("the owner confirms: it counts now", async () => {
    ledger.findById.mockReturnValue(buildQuery(pendingEntry));
    invoiceStub.findById.mockReturnValue(buildQuery(invoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(buildQuery(invoice({ amountPaid: 5_000 })));
    await confirmPendingPayment("pay-1", owner);
    expect(ledger.updateOne).toHaveBeenCalledWith(
      { _id: "pay-1", status: "pending_confirmation" },
      { $set: expect.objectContaining({ status: "recorded", confirmedByUserId: "o1" }) },
    );
    expect(invoiceStub.findOneAndUpdate).toHaveBeenCalled();
  });

  it("only the owner or manager reverses, and the invoice owes it again", async () => {
    ledger.findById.mockReturnValue(buildQuery({ ...pendingEntry, status: "recorded" }));
    invoiceStub.findById.mockReturnValue(
      buildQuery(invoice({ status: "paid", amountPaid: 20_000 })),
    );
    invoiceStub.findOneAndUpdate.mockReturnValue(buildQuery(invoice({ amountPaid: 15_000 })));

    await expect(
      reversePayment("pay-1", { userId: "x", role: "custodian" }, "wrong"),
    ).rejects.toThrow(/owner or the property manager/);
    await reversePayment("pay-1", owner, "Recorded twice");
    expect(invoiceStub.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: "inv-1", amountPaid: 20_000 },
      { $set: expect.objectContaining({ amountPaid: 15_000, status: "pending" }) },
      expect.anything(),
    );
  });
});

describe("voiding (PAY-7)", () => {
  it("an invoice with money on it, or cash waiting, can't be voided", async () => {
    expect(await invoiceHasPayments({ _id: "inv-1", amountPaid: 100 })).toBe(true);
    ledger.exists.mockResolvedValue({ _id: "pay-1" });
    expect(await invoiceHasPayments({ _id: "inv-1", amountPaid: 0 })).toBe(true);
    ledger.exists.mockResolvedValue(null);
    expect(await invoiceHasPayments({ _id: "inv-1", amountPaid: 0 })).toBe(false);
  });
});

describe("credit and refunds (PAY-1, PAY-8)", () => {
  it("credit pays what it can of a new invoice", async () => {
    tenantCredit.aggregate
      .mockResolvedValueOnce([{ total: 3_000 }])
      .mockResolvedValueOnce([{ total: 0 }]);
    invoiceStub.findOneAndUpdate.mockReturnValue(buildQuery(invoice({ amountPaid: 3_000 })));
    const result = await applyCreditToInvoice(invoice());
    expect(result.applied).toBe(3_000);
    expect(tenantCredit.create).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "applied", amount: -3_000 }),
    );
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({ source: "credit", amount: 3_000 }),
    );
  });

  it("the same credit is never spent twice: if the balance went below zero, undo", async () => {
    // Someone else spends it each time: 3,000 before our write, below zero after.
    let wrote = false;
    tenantCredit.create.mockImplementation(async () => {
      wrote = true;
      return { _id: "credit-x" };
    });
    tenantCredit.aggregate.mockImplementation(async () => {
      const total = wrote ? -3_000 : 3_000;
      wrote = false;
      return [{ total }];
    });
    const result = await applyCreditToInvoice(invoice());
    expect(result.applied).toBe(0);
    expect(tenantCredit.deleteOne).toHaveBeenCalledTimes(3);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("only the owner or manager records a refund, never more than the credit", async () => {
    const base = {
      tenantId: "t1",
      ownerId: "o1",
      propertyId: "p1",
      amount: 1_000,
      method: "M-Pesa",
      reason: "Moved out",
    };
    await expect(
      recordRefund({ ...base, actor: { userId: "c1", role: "custodian" } }),
    ).rejects.toThrow(/owner or the property manager/);
    tenantCredit.aggregate.mockResolvedValueOnce([{ total: -500 }]);
    await expect(recordRefund({ ...base, actor: owner })).rejects.toThrow(
      /more than the tenant's credit/,
    );
    expect(tenantCredit.deleteOne).toHaveBeenCalled();
  });
});

describe("paying invoices from a deposit (DEP-3)", () => {
  it("oldest first, never more than the deposit", async () => {
    invoiceStub.find.mockReturnValue(
      buildQuery([
        invoice({ _id: "old", amountDue: 5_000 }),
        invoice({ _id: "new", amountDue: 10_000 }),
      ]),
    );
    invoiceStub.findOneAndUpdate
      .mockReturnValueOnce(buildQuery(invoice({ _id: "old", status: "paid", amountPaid: 5_000 })))
      .mockReturnValueOnce(buildQuery(invoice({ _id: "new", amountPaid: 3_000 })));
    const result = await payOpenInvoicesFrom({
      tenantId: "t1",
      amount: 8_000,
      method: "Other",
      reference: "Taken from the deposit",
      actor: owner,
    });
    expect(result.used).toBe(8_000);
    expect(invoiceStub.find).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1" }));
    const amounts = ledger.create.mock.calls.map((c) => (c[0] as { amount: number }).amount);
    expect(amounts).toEqual([5_000, 3_000]);
  });
});

describe("currencies (client decision 2026-12-11)", () => {
  it("records without a currency count as KES; others match exactly", () => {
    expect(currencyFilter("KES")).toEqual({ currency: { $in: ["KES", null] } });
    expect(currencyFilter("USD")).toEqual({ currency: "USD" });
    expect(currencyFilter("nonsense")).toEqual({ currency: { $in: ["KES", null] } });
  });

  it("credit is spent only on an invoice in its own currency", async () => {
    tenantCredit.aggregate
      .mockResolvedValueOnce([{ total: 30 }])
      .mockResolvedValueOnce([{ total: 0 }]);
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery(invoice({ currency: "USD", amountDue: 200, amountPaid: 30 })),
    );
    const result = await applyCreditToInvoice(invoice({ currency: "USD", amountDue: 200 }));
    expect(result.applied).toBe(30);
    const match = tenantCredit.aggregate.mock.calls[0][0][0].$match;
    expect(match).toEqual({ tenantId: "t1", currency: "USD" });
    expect(tenantCredit.create).toHaveBeenCalledWith(
      expect.objectContaining({ currency: "USD", amount: -30 }),
    );
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({ currency: "USD", source: "credit" }),
    );
  });

  it("a payment carries its invoice's currency", async () => {
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery(invoice({ currency: "UGX", amountPaid: 20_000, status: "paid" })),
    );
    await recordManualPayment({
      invoice: invoice({ currency: "UGX" }),
      actor: owner,
      amount: 20_000,
      method: "Bank",
      reference: "B-1",
      paidOn: new Date("2026-11-05T08:00:00Z"),
    });
    expect(ledger.create).toHaveBeenCalledWith(expect.objectContaining({ currency: "UGX" }));
  });

  it("a deposit pays only invoices in its own currency", async () => {
    invoiceStub.find.mockReturnValue(buildQuery([]));
    await payOpenInvoicesFrom({
      tenantId: "t1",
      amount: 100,
      method: "Other",
      reference: "Taken from the deposit",
      actor: owner,
      currency: "USD",
    });
    expect(invoiceStub.find).toHaveBeenCalledWith(expect.objectContaining({ currency: "USD" }));
  });

  it("the credit history shows credit left in an earlier currency", async () => {
    tenantCredit.find.mockReturnValue(
      buildQuery([{ _id: "c1", kind: "overpayment", amount: 1_500 }]),
    );
    tenantCredit.aggregate.mockResolvedValueOnce([{ _id: "KES", total: 1_500 }]);
    const history = await creditHistory("t1", "USD");
    expect(history.currency).toBe("USD");
    expect(history.balance).toBe(0);
    expect(history.balances).toEqual({ USD: 0, KES: 1_500 });
    expect(history.entries[0].currency).toBe("KES");
  });
});
