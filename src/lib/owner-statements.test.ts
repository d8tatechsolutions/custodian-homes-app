/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Task", () => ({ Task: getModelStubs().task }));
vi.mock("@/models/Remittance", async () => {
  const { createModelStub } = await import("@/test/utils/model-mocks");
  return { Remittance: createModelStub() };
});

import { ownerStatement, periodRange } from "@/lib/owner-statements";
import { Remittance } from "@/models/Remittance";

const remittance = Remittance as unknown as ReturnType<
  typeof import("@/test/utils/model-mocks").createModelStub
>;
const { invoice, task } = getModelStubs();

beforeEach(() => {
  resetModelStubs();
  remittance.find.mockReset();
  // Two invoices: 50,000 rent + 5,000 service charge, paid in full; 40,000 rent, half paid.
  invoice.find.mockReturnValue(
    buildQuery([
      { amountDue: 55_000, amountPaid: 55_000, rentAmount: 50_000 },
      { amountDue: 40_000, amountPaid: 20_000, rentAmount: 40_000 },
    ]),
  );
  task.find.mockReturnValue(
    buildQuery([{ cost: { labourAmount: 3_000, materialsAmount: 2_000 } }]),
  );
  remittance.find.mockReturnValue(
    buildQuery([
      { _id: "r1", amount: 30_000, method: "mpesa", paidOn: new Date(), status: "confirmed" },
      { _id: "r2", amount: 9_999, method: "cash", paidOn: new Date(), status: "disputed" },
    ]),
  );
});

describe("owner statement (decision 2026-12-03)", () => {
  it("fee is on the rent collected, never the service charge", async () => {
    const s = await ownerStatement({
      _id: "ap",
      propertyId: "p",
      feePercent: 10,
      rentTo: "owner",
      period: "2026-11",
    });
    expect(s.billed).toBe(95_000);
    expect(s.collected).toBe(75_000);
    expect(s.rentCollected).toBe(70_000);
    expect(s.fee).toBe(7_000);
    expect(s.repairs).toBe(5_000);
    expect(s.feeDueToManager).toBe(7_000);
    expect(s.dueToOwner).toBe(0);
  });

  it("rent to the manager: collected less fee, repairs and money already sent (disputed not counted)", async () => {
    const s = await ownerStatement({
      _id: "ap",
      propertyId: "p",
      feePercent: 10,
      rentTo: "manager",
      period: "2026-11",
    });
    expect(s.remitted).toBe(30_000);
    expect(s.dueToOwner).toBe(75_000 - 7_000 - 5_000 - 30_000);
    expect(s.feeDueToManager).toBe(0);
  });

  it("only issued invoices of that month and owner-paid repairs finished that month", async () => {
    await ownerStatement({
      _id: "ap",
      propertyId: "p",
      feePercent: 5,
      rentTo: "owner",
      period: "2026-02",
    });
    expect(invoice.find).toHaveBeenCalledWith({
      propertyId: "p",
      period: "2026-02",
      status: { $nin: ["draft", "void"] },
      deletedAt: null,
    });
    expect(task.find).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "done",
        "cost.payer": "owner",
        completedAt: { $gte: "2026-02-01T00:00:00.000Z", $lt: "2026-03-01T00:00:00.000Z" },
      }),
    );
  });

  it("month ranges roll over the year", () => {
    expect(periodRange("2026-12").to.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});
