/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const ledger = vi.hoisted(() => ({ outstandingFor: vi.fn(), payOpenInvoicesFrom: vi.fn() }));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/billing-currency", () => ({ billingCurrency: vi.fn().mockResolvedValue("KES") }));
vi.mock("@/lib/invoice-payments", () => ledger);
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));
vi.mock("@/models/Deposit", async () => {
  const { createModelStub } = await import("@/test/utils/model-mocks");
  return {
    Deposit: createModelStub(),
    DEDUCTION_KINDS: ["damage", "unpaid_rent", "cleaning", "other"],
  };
});

import {
  disputeDeductions,
  proposeDeductions,
  recordDepositPaid,
  settleDeposit,
} from "@/lib/deposits";
import { Deposit as DepositModel } from "@/models/Deposit";

const deposit = DepositModel as unknown as ReturnType<
  typeof import("@/test/utils/model-mocks").createModelStub
>;
const { tenant, user } = getModelStubs();
const owner = { userId: "o1", role: "admin" };
const PHOTO = "https://abc.ufs.sh/f/crack";

const held = (over: Record<string, unknown> = {}) => ({
  _id: "dep-1",
  tenantId: "t1",
  propertyId: "p1",
  ownerId: "o1",
  amount: 30_000,
  paidAmount: 30_000,
  status: "held",
  deductions: [],
  ...over,
});

beforeEach(() => {
  resetModelStubs();
  for (const fn of Object.values(deposit)) fn.mockReset();
  ledger.outstandingFor.mockReset().mockResolvedValue(0);
  ledger.payOpenInvoicesFrom.mockReset().mockResolvedValue({ used: 0 });
  deposit.updateOne.mockResolvedValue({ modifiedCount: 1 });
  tenant.findById.mockReturnValue(buildQuery({ userId: "tu1" }));
  user.findById.mockReturnValue(buildQuery({ role: "tenant" }));
});

describe("deductions (DEP-2)", () => {
  it("damage needs a photo; only the owner side lists deductions", async () => {
    deposit.findById.mockReturnValue(buildQuery(held()));
    await expect(
      proposeDeductions({
        id: "dep-1",
        actor: owner,
        deductions: [{ kind: "damage", amount: 5_000, description: "Broken window" }],
      }),
    ).rejects.toThrow(/photo/);
    await expect(
      proposeDeductions({
        id: "dep-1",
        actor: { userId: "c1", role: "caretaker" },
        deductions: [],
      }),
    ).rejects.toThrow(/owner or the property manager/);
  });

  it("unpaid rent is added by itself and the tenant gets 7 days", async () => {
    deposit.findById.mockReturnValue(buildQuery(held()));
    ledger.outstandingFor.mockResolvedValue(8_000);
    await proposeDeductions({
      id: "dep-1",
      actor: owner,
      deductions: [
        { kind: "damage", amount: 5_000, description: "Broken window", photos: [PHOTO] },
        // A typed unpaid-rent line is ignored: it is computed.
        { kind: "unpaid_rent", amount: 1, description: "typed" },
      ],
    });
    const [, update] = deposit.updateOne.mock.calls[0];
    expect(update.$set.status).toBe("proposed");
    expect(update.$set.deductions).toEqual([
      expect.objectContaining({ kind: "damage", amount: 5_000 }),
      expect.objectContaining({ kind: "unpaid_rent", amount: 8_000 }),
    ]);
    const days =
      (update.$set.disputeUntil.getTime() - update.$set.proposedAt.getTime()) / 86_400_000;
    expect(days).toBe(7);
  });

  it("never more than the deposit paid", async () => {
    deposit.findById.mockReturnValue(buildQuery(held()));
    ledger.outstandingFor.mockResolvedValue(0);
    await expect(
      proposeDeductions({
        id: "dep-1",
        actor: owner,
        deductions: [{ kind: "cleaning", amount: 40_000, description: "Everything" }],
      }),
    ).rejects.toThrow(/more than the deposit/);
  });

  it("only the tenant disputes, and only within the 7 days", async () => {
    deposit.findById.mockReturnValue(
      buildQuery(held({ status: "proposed", disputeUntil: new Date(Date.now() + 86_400_000) })),
    );
    await expect(
      disputeDeductions({ id: "dep-1", tenantUserId: "intruder", reason: "No" }),
    ).rejects.toThrow(/not found/);
    await disputeDeductions({ id: "dep-1", tenantUserId: "tu1", reason: "The crack was there" });
    expect(deposit.updateOne).toHaveBeenCalledWith(
      { _id: "dep-1", status: "proposed" },
      { $set: expect.objectContaining({ status: "disputed" }) },
    );

    deposit.findById.mockReturnValue(
      buildQuery(held({ status: "proposed", disputeUntil: new Date(Date.now() - 1_000) })),
    );
    await expect(
      disputeDeductions({ id: "dep-1", tenantUserId: "tu1", reason: "Late" }),
    ).rejects.toThrow(/have passed/);
  });
});

describe("settling (DEP-2, DEP-3)", () => {
  it("not while the tenant can still dispute", async () => {
    deposit.findById.mockReturnValue(
      buildQuery(held({ status: "proposed", disputeUntil: new Date(Date.now() + 86_400_000) })),
    );
    await expect(
      settleDeposit({ id: "dep-1", actor: owner, refundMethod: "M-Pesa" }),
    ).rejects.toThrow(/still has time/);
  });

  it("unpaid rent first, then deductions, then the rest refunded", async () => {
    deposit.findById.mockReturnValue(
      buildQuery(
        held({
          status: "proposed",
          disputeUntil: new Date(Date.now() - 1_000),
          deductions: [
            { kind: "damage", amount: 5_000, description: "Window", photos: [PHOTO] },
            { kind: "unpaid_rent", amount: 8_000, description: "Rent" },
          ],
        }),
      ),
    );
    ledger.outstandingFor.mockResolvedValueOnce(8_000).mockResolvedValueOnce(0);
    ledger.payOpenInvoicesFrom.mockResolvedValue({ used: 8_000 });

    const result = await settleDeposit({
      id: "dep-1",
      actor: owner,
      refundMethod: "M-Pesa",
      refundReference: "QX1",
    });

    expect(ledger.payOpenInvoicesFrom).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", amount: 8_000 }),
    );
    expect(result).toEqual({ debtCovered: 8_000, deducted: 5_000, refunded: 17_000, stillOwed: 0 });
  });

  it("a debt bigger than the deposit stays owed", async () => {
    deposit.findById.mockReturnValue(buildQuery(held()));
    ledger.outstandingFor.mockResolvedValueOnce(50_000).mockResolvedValueOnce(20_000);
    ledger.payOpenInvoicesFrom.mockResolvedValue({ used: 30_000 });
    const result = await settleDeposit({ id: "dep-1", actor: owner, refundMethod: "Cash" });
    expect(result).toEqual({ debtCovered: 30_000, deducted: 0, refunded: 0, stillOwed: 20_000 });
  });

  it("is settled once", async () => {
    deposit.findById.mockReturnValue(buildQuery(held()));
    deposit.updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
    await expect(
      settleDeposit({ id: "dep-1", actor: owner, refundMethod: "Cash" }),
    ).rejects.toThrow(/already settled/);
    expect(ledger.payOpenInvoicesFrom).not.toHaveBeenCalled();
  });
});

describe("recording a deposit paid outside (DEP-1)", () => {
  it("held at once, never dated in the future", async () => {
    deposit.create.mockResolvedValue({ _id: "dep-2" });
    const tenantRow = { _id: "t1", ownerId: "o1", propertyId: "p1" };
    await expect(
      recordDepositPaid({
        tenant: tenantRow,
        actor: owner,
        amount: 10_000,
        paidOn: new Date(Date.now() + 86_400_000),
      }),
    ).rejects.toThrow(/future/);
    await recordDepositPaid({
      tenant: tenantRow,
      actor: owner,
      amount: 10_000,
      paidOn: new Date("2026-01-01"),
    });
    expect(deposit.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: "held", amount: 10_000, paidAmount: 10_000 }),
    );
  });
});
