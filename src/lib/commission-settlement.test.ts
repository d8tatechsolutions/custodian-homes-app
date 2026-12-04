/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const helpers = vi.hoisted(() => ({ ownsOrManages: vi.fn(), notifyUser: vi.fn() }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/commission", () => ({ ownsOrManages: helpers.ownsOrManages }));
vi.mock("@/lib/notifications", () => ({ notifyUser: helpers.notifyUser }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/CommissionAccrual", async () => {
  const { createModelStub } = await import("@/test/utils/model-mocks");
  return { CommissionAccrual: createModelStub() };
});

import {
  answerCommissionPayment,
  markCommissionPaid,
  restoreCommission,
  runCommissionClawbacks,
} from "@/lib/commission-settlement";
import { CommissionAccrual } from "@/models/CommissionAccrual";

const accrual = CommissionAccrual as unknown as ReturnType<
  typeof import("@/test/utils/model-mocks").createModelStub
>;
const { lease, property } = getModelStubs();
const row = (over: Record<string, unknown> = {}) => ({
  _id: "a1",
  brokerUserId: "b1",
  propertyId: "p1",
  leaseId: "l1",
  invoiceId: "i1",
  kind: "initial",
  status: "approved",
  netMinor: 2_000_000,
  ...over,
});

beforeEach(() => {
  resetModelStubs();
  for (const fn of Object.values(accrual)) fn.mockReset();
  helpers.ownsOrManages.mockReset().mockResolvedValue(true);
  helpers.notifyUser.mockReset().mockResolvedValue(true);
  accrual.updateOne.mockResolvedValue({ modifiedCount: 1 });
  property.findById.mockReturnValue(buildQuery({ ownerId: "o1" }));
});

describe("commission paid outside (BRK-3)", () => {
  it("the owner side marks it paid with a reference; others cannot", async () => {
    accrual.findById.mockReturnValue(buildQuery(row()));
    helpers.ownsOrManages.mockResolvedValueOnce(false);
    await expect(
      markCommissionPaid({
        accrualId: "a1",
        actor: { userId: "x", role: "admin" },
        method: "M-Pesa",
        reference: "QX1",
      }),
    ).rejects.toThrow(/not found/);
    await markCommissionPaid({
      accrualId: "a1",
      actor: { userId: "o1", role: "admin" },
      method: "M-Pesa",
      reference: "QX1",
    });
    expect(accrual.updateOne).toHaveBeenCalledWith(
      { _id: "a1", status: { $in: ["eligible", "approved"] } },
      { $set: expect.objectContaining({ status: "paid", ownerPaidReference: "QX1" }) },
    );
    expect(helpers.notifyUser).toHaveBeenCalledWith(
      "b1",
      expect.objectContaining({ type: "broker:commission" }),
    );
  });

  it("not before the tenant has paid (no due commission)", async () => {
    accrual.findById.mockReturnValue(buildQuery(row({ status: "pending" })));
    await expect(
      markCommissionPaid({
        accrualId: "a1",
        actor: { userId: "o1", role: "admin" },
        method: "Bank",
        reference: "R",
      }),
    ).rejects.toThrow(/due/);
  });

  it("only the broker answers, once", async () => {
    accrual.findById.mockReturnValue(buildQuery(row({ status: "paid" })));
    await expect(
      answerCommissionPayment({ accrualId: "a1", brokerUserId: "b2", answer: "confirm" }),
    ).rejects.toThrow(/not found/);
    await answerCommissionPayment({ accrualId: "a1", brokerUserId: "b1", answer: "confirm" });
    expect(accrual.updateOne).toHaveBeenCalledWith(
      { _id: "a1", status: "paid", brokerConfirmedAt: null },
      { $set: { brokerConfirmedAt: expect.any(Date) } },
    );
  });
});

describe("automatic claw-back (BRK-1)", () => {
  it("cancels unpaid and records owed-back paid commission when the tenant left within 3 months", async () => {
    accrual.find.mockReturnValue(
      buildQuery([
        row({ _id: "a1", leaseId: "l1" }),
        row({ _id: "a2", leaseId: "l2", status: "paid" }),
        row({ _id: "a3", leaseId: "l3" }),
      ]),
    );
    lease.find.mockReturnValue(
      buildQuery([
        { _id: "l1", startDate: new Date("2027-01-01"), endDate: new Date("2027-02-15") },
        { _id: "l2", startDate: new Date("2027-01-01"), endDate: new Date("2027-03-01") },
        { _id: "l3", startDate: new Date("2026-01-01"), endDate: new Date("2027-02-01") },
      ]),
    );
    const result = await runCommissionClawbacks(new Date("2027-03-05"));
    expect(result).toEqual({ taken: 2 });
    expect(accrual.updateOne).toHaveBeenCalledWith(expect.objectContaining({ _id: "a1" }), {
      $set: expect.objectContaining({ status: "reversed", autoClawback: true }),
    });
    expect(accrual.create).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "clawback", netMinor: -2_000_000, brokerUserId: "b1" }),
    );
    // Overridden ones are never taken again.
    expect(accrual.find.mock.calls[0][0]).toMatchObject({ clawbackOverridden: { $ne: true } });
  });

  it("only the system administrator restores, and it sticks", async () => {
    accrual.findById.mockReturnValue(buildQuery(row({ status: "reversed", autoClawback: true })));
    await expect(
      restoreCommission({ accrualId: "a1", actor: { userId: "o1", role: "admin" } }),
    ).rejects.toThrow(/system administrator/);
    await restoreCommission({ accrualId: "a1", actor: { userId: "s1", role: "system-admin" } });
    expect(accrual.updateOne).toHaveBeenCalledWith(
      { _id: "a1", status: "reversed" },
      { $set: expect.objectContaining({ status: "eligible", clawbackOverridden: true }) },
    );
  });
});
