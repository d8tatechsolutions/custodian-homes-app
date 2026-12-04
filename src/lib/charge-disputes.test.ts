/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const notify = vi.hoisted(() => ({ notifyUser: vi.fn() }));
const ledger = vi.hoisted(() => ({ invoiceHasPayments: vi.fn() }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => notify);
vi.mock("@/lib/invoice-payments", () => ledger);
vi.mock("@/lib/manager-appointments", () => ({
  activeAppointmentFor: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));

import { decideChargeDispute, disputeCharge } from "@/lib/charge-disputes";

const { invoice, tenant } = getModelStubs();
const NOW = new Date("2027-01-10T09:00:00.000Z");
const charge = (over: Record<string, unknown> = {}) => ({
  _id: "i1",
  tenantId: "t1",
  propertyId: "p1",
  ownerId: "o1",
  invoiceNumber: "INV-9",
  status: "pending",
  kind: "charge",
  charge: { reason: "Window", photos: ["x"], disputeUntil: new Date("2027-01-12"), dispute: null },
  ...over,
});

beforeEach(() => {
  resetModelStubs();
  notify.notifyUser.mockReset().mockResolvedValue(true);
  ledger.invoiceHasPayments.mockReset().mockResolvedValue(false);
  invoice.updateOne.mockResolvedValue({ modifiedCount: 1 });
  tenant.findById.mockReturnValue(buildQuery({ userId: "tu1" }));
});

describe("disputing a repair charge (TSK-2)", () => {
  it("only the tenant's own charge, within the 7 days, once", async () => {
    invoice.findOne.mockReturnValue(buildQuery(charge()));
    await expect(
      disputeCharge({ invoiceId: "i1", tenantIds: ["other"], reason: "Not me", now: NOW }),
    ).rejects.toThrow(/not found/);
    await disputeCharge({
      invoiceId: "i1",
      tenantIds: ["t1"],
      reason: "It was broken already",
      now: NOW,
    });
    expect(invoice.updateOne).toHaveBeenCalledWith(
      { _id: "i1", "charge.dispute": null },
      expect.objectContaining({
        $set: expect.objectContaining({
          "charge.dispute": expect.objectContaining({ status: "open" }),
        }),
      }),
    );
    expect(notify.notifyUser).toHaveBeenCalledWith(
      "o1",
      expect.objectContaining({ type: "invoice:charge-dispute" }),
    );

    invoice.findOne.mockReturnValue(buildQuery(charge()));
    await expect(
      disputeCharge({
        invoiceId: "i1",
        tenantIds: ["t1"],
        reason: "Too late",
        now: new Date("2027-01-20"),
      }),
    ).rejects.toThrow(/7 days/);
  });

  it("the owner side drops it (voided) only when nothing was paid", async () => {
    const open = charge({ charge: { ...charge().charge, dispute: { status: "open" } } });
    invoice.findOne.mockReturnValue(buildQuery(open));
    await expect(
      decideChargeDispute({
        invoiceId: "i1",
        actor: { userId: "c1", role: "caretaker" },
        decision: "drop",
      }),
    ).rejects.toThrow(/owner or the property manager/);
    ledger.invoiceHasPayments.mockResolvedValue(true);
    await expect(
      decideChargeDispute({
        invoiceId: "i1",
        actor: { userId: "o1", role: "admin" },
        decision: "drop",
      }),
    ).rejects.toThrow(/credit/);
    ledger.invoiceHasPayments.mockResolvedValue(false);
    await decideChargeDispute({
      invoiceId: "i1",
      actor: { userId: "o1", role: "admin" },
      decision: "drop",
    });
    expect(invoice.updateOne).toHaveBeenLastCalledWith(expect.objectContaining({ amountPaid: 0 }), {
      $set: expect.objectContaining({ status: "void", "charge.dispute.status": "upheld" }),
    });
  });
});
