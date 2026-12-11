/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const notify = vi.hoisted(() => ({ notifyUser: vi.fn() }));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => notify);
vi.mock("@/lib/fx-rates", () => ({
  getRates: vi.fn().mockResolvedValue({ rates: { USD: 1, KES: 125 } }),
}));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));

import { applyLateFees, lateFeeFor, waiveLateFee } from "@/lib/late-fees";

const { invoice, property, tenant } = getModelStubs();
const owner = { userId: "o1", role: "admin" };
const NOW = new Date("2027-01-20T03:00:00.000Z");
const FROM = new Date("2026-12-15T00:00:00.000Z");

beforeEach(() => {
  resetModelStubs();
  notify.notifyUser.mockReset().mockResolvedValue(true);
  tenant.findById.mockReturnValue(buildQuery({ userId: "tu1" }));
  invoice.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("the fee (INV-4)", () => {
  it("a percentage of the unpaid balance, then the cap", () => {
    expect(lateFeeFor(20_000, { percent: 5, cap: 0 })).toBe(1_000);
    expect(lateFeeFor(20_000, { percent: 5, cap: 600 })).toBe(600);
    expect(lateFeeFor(0, { percent: 5, cap: 0 })).toBe(0);
    expect(lateFeeFor(20_000, { percent: 0, cap: 0 })).toBe(0);
  });
});

describe("in other currencies (2026-12-11)", () => {
  it("keeps cents in dollars", () => {
    expect(lateFeeFor(384.12, { percent: 5, cap: 0 }, "USD")).toBe(19.21);
  });

  it("caps an old KES bill in KES after the home switches to USD", async () => {
    property.find.mockReturnValue(
      buildQuery([
        {
          _id: "p1",
          currency: "USD",
          billing: { lateFee: { percent: 5, cap: 4, afterDays: 7 }, lateFeeFrom: FROM },
        },
      ]),
    );
    invoice.find.mockReturnValue(
      buildQuery([
        { _id: "i1", tenantId: "t1", amountDue: 20_000, currency: "KES", status: "pending" },
      ]),
    );
    await applyLateFees(NOW);
    // $4 is KES 500, not KES 4.
    expect(invoice.updateOne.mock.calls[0][1].$inc).toEqual({ amountDue: 500 });
  });
});

describe("adding it (INV-4)", () => {
  it("only rent invoices overdue past the days, due after the fee was turned on, once", async () => {
    property.find.mockReturnValue(
      buildQuery([
        {
          _id: "p1",
          billing: { lateFee: { percent: 5, cap: 0, afterDays: 7 }, lateFeeFrom: FROM },
        },
      ]),
    );
    invoice.find.mockReturnValue(
      buildQuery([
        {
          _id: "i1",
          tenantId: "t1",
          invoiceNumber: "INV-1",
          amountDue: 20_000,
          amountPaid: 4_000,
          status: "pending",
        },
      ]),
    );
    const result = await applyLateFees(NOW);
    expect(result).toEqual({ added: 1 });
    const [filter] = invoice.find.mock.calls[0];
    expect(filter).toMatchObject({
      propertyId: "p1",
      kind: { $in: ["rent", null] },
      dueDate: { $lt: new Date("2027-01-13T03:00:00.000Z"), $gte: FROM },
      "lines.kind": { $ne: "late_fee" },
    });
    // 5% of the 16,000 still unpaid.
    expect(invoice.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: "i1", "lines.kind": { $ne: "late_fee" } }),
      {
        $push: { lines: { kind: "late_fee", label: "Late fee", amount: 800 } },
        $inc: { amountDue: 800 },
      },
    );
    expect(notify.notifyUser).toHaveBeenCalledWith(
      "tu1",
      expect.objectContaining({
        type: "invoice:late-fee",
        body: "A late fee of KES 800 was added to invoice INV-1.",
      }),
    );
  });

  it("a property that never turned it on is left alone", async () => {
    property.find.mockReturnValue(
      buildQuery([{ _id: "p1", billing: { lateFee: { percent: 5, cap: 0, afterDays: 7 } } }]),
    );
    const result = await applyLateFees(NOW);
    expect(result).toEqual({ added: 0 });
    expect(invoice.find).not.toHaveBeenCalled();
  });

  it("an invoice claimed by another run is not told twice", async () => {
    property.find.mockReturnValue(
      buildQuery([
        {
          _id: "p1",
          billing: { lateFee: { percent: 5, cap: 0, afterDays: 7 }, lateFeeFrom: FROM },
        },
      ]),
    );
    invoice.find.mockReturnValue(
      buildQuery([{ _id: "i1", tenantId: "t1", amountDue: 20_000, amountPaid: 0, status: "new" }]),
    );
    invoice.updateOne.mockResolvedValue({ modifiedCount: 0 });
    expect(await applyLateFees(NOW)).toEqual({ added: 0 });
    expect(notify.notifyUser).not.toHaveBeenCalled();
  });
});

describe("waiving it (INV-4)", () => {
  const withFee = (over: Record<string, unknown> = {}) => ({
    _id: "i1",
    amountDue: 20_800,
    amountPaid: 0,
    status: "pending",
    lines: [{ kind: "late_fee", label: "Late fee", amount: 800 }],
    ...over,
  });

  it("only the owner side", async () => {
    await expect(
      waiveLateFee({ invoiceId: "i1", actor: { userId: "c1", role: "caretaker" } }),
    ).rejects.toThrow(/owner or the property manager/);
  });

  it("takes the line off and lowers what is owed, guarded against a payment in between", async () => {
    invoice.findById.mockReturnValue(buildQuery(withFee()));
    expect(await waiveLateFee({ invoiceId: "i1", actor: owner })).toEqual({ waived: 800 });
    expect(invoice.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: "i1", amountDue: 20_800, amountPaid: { $lte: 20_000 } }),
      { $pull: { lines: { kind: "late_fee" } }, $inc: { amountDue: -800 } },
    );
  });

  it("not once part of the fee was paid, nor on a paid invoice", async () => {
    invoice.findById.mockReturnValue(buildQuery(withFee({ amountPaid: 20_400 })));
    await expect(waiveLateFee({ invoiceId: "i1", actor: owner })).rejects.toThrow(/credit/);
    invoice.findById.mockReturnValue(buildQuery(withFee({ status: "paid", amountPaid: 20_800 })));
    await expect(waiveLateFee({ invoiceId: "i1", actor: owner })).rejects.toThrow(/unpaid/);
    expect(invoice.updateOne).not.toHaveBeenCalled();
  });
});
