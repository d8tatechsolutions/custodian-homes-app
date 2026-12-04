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
  checkPaymentDate,
  confirmPendingPayment,
  invoiceHasPayments,
  recordManualPayment,
  reversePayment,
} from "@/lib/invoice-payments";
import { notifyInvoicePaid, notifyUser } from "@/lib/notifications";

const { invoice: invoiceStub, invoicePayment: ledger } = getModelStubs();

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
