/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const m = vi.hoisted(() => ({
  allocateUnit: vi.fn(),
  becomeTenant: vi.fn(),
  nextInvoiceNumber: vi.fn(),
  serviceFee: vi.fn(),
  billing: vi.fn(),
}));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/allocation", () => ({ allocateUnit: m.allocateUnit }));
vi.mock("@/lib/account-role", () => ({ becomeTenant: m.becomeTenant }));
vi.mock("@/lib/invoice-numbering", () => ({ nextInvoiceNumber: m.nextInvoiceNumber }));
vi.mock("@/lib/service-fees", () => ({ loadServiceFeeForUnit: m.serviceFee }));
vi.mock("@/lib/billing-accounts", () => ({
  resolveBillingAccountForLease: m.billing,
  billingFieldsFromAccount: () => null,
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Listing", () => ({ Listing: getModelStubs().listing }));
vi.mock("@/models/Application", () => ({ Application: getModelStubs().application }));
vi.mock("@/models/Deposit", async () => {
  const { createModelStub } = await import("@/test/utils/model-mocks");
  return { Deposit: createModelStub() };
});

import { cancelMoveIn, completeMoveIn, MoveInError, startMoveIn } from "@/lib/move-in";
import { Deposit as DepositModel } from "@/models/Deposit";

const deposit = DepositModel as unknown as ReturnType<
  typeof import("@/test/utils/model-mocks").createModelStub
>;
const { unit, property, invoice, lease, listing, application, user } = getModelStubs();

const app = {
  _id: "app-1",
  unitId: "u1",
  propertyId: "p1",
  ownerId: "o1",
  applicantUserId: "m1",
};
const now = new Date("2026-12-04T09:00:00Z");

beforeEach(() => {
  resetModelStubs();
  for (const fn of Object.values(deposit)) fn.mockReset();
  for (const fn of Object.values(m)) fn.mockReset();
  deposit.create.mockResolvedValue({ _id: "dep-1" });
  deposit.updateOne.mockResolvedValue({ modifiedCount: 1 });
  m.nextInvoiceNumber.mockResolvedValue("INV-2026-12-0001");
  m.serviceFee.mockResolvedValue(null);
  m.billing.mockResolvedValue(null);
  unit.findOne.mockReturnValue(
    buildQuery({ _id: "u1", status: "available", rent: 30_000, propertyId: "p1" }),
  );
  unit.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  property.findById.mockReturnValue(
    buildQuery({ _id: "p1", price: 25_000, blocks: [], billing: {} }),
  );
  listing.findOne.mockReturnValue(buildQuery(null));
  invoice.create.mockImplementation(async (doc: Record<string, unknown>) => ({
    _id: "inv-1",
    ...doc,
  }));
  application.updateOne.mockResolvedValue({ modifiedCount: 1 });
  user.findById.mockReturnValue(buildQuery({ role: "member" }));
});

describe("starting a move-in (TEN-1, DEP-1)", () => {
  it("holds the unit 7 days and bills the deposit and first month", async () => {
    const result = await startMoveIn({ application: app, tenantId: "t1", now });
    expect(unit.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: "u1", status: "available" }),
      { $set: { reservedForUserId: "m1", reservedUntil: new Date("2026-12-11T09:00:00Z") } },
    );
    // Property default: 1 month's deposit.
    expect(invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "move_in",
        applicationId: "app-1",
        leaseId: "",
        rentAmount: 30_000,
        depositAmount: 30_000,
        amountDue: 60_000,
        status: "pending",
      }),
    );
    expect(result.amountDue).toBe(60_000);
    expect(deposit.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 30_000, status: "billed", invoiceId: "inv-1" }),
    );
  });

  it("the unit's listed deposit months win", async () => {
    listing.findOne.mockReturnValue(buildQuery({ depositMonths: 2 }));
    await startMoveIn({ application: app, tenantId: "t1", now });
    expect(invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({ depositAmount: 60_000, amountDue: 90_000 }),
    );
  });

  it("refuses a unit that is let, held for someone else, or in another property", async () => {
    unit.findOne.mockReturnValue(buildQuery({ _id: "u1", status: "occupied", propertyId: "p1" }));
    await expect(startMoveIn({ application: app, tenantId: "t1", now })).rejects.toThrow(
      /no longer vacant/,
    );

    unit.findOne.mockReturnValue(buildQuery({ _id: "u1", status: "available", propertyId: "p1" }));
    unit.updateOne.mockResolvedValue({ matchedCount: 0, modifiedCount: 0 });
    await expect(startMoveIn({ application: app, tenantId: "t1", now })).rejects.toThrow(
      /held for someone else/,
    );

    unit.findOne.mockReturnValue(
      buildQuery({ _id: "u1", status: "available", propertyId: "other" }),
    );
    await expect(startMoveIn({ application: app, tenantId: "t1", now })).rejects.toBeInstanceOf(
      MoveInError,
    );
    expect(invoice.create).not.toHaveBeenCalled();
  });
});

describe("completing a move-in", () => {
  const paid = {
    _id: "inv-1",
    applicationId: "app-1",
    tenantId: "t1",
    unitId: "u1",
    ownerId: "o1",
    rentAmount: 30_000,
    depositAmount: 30_000,
  };

  it("moves the tenant in, ties the invoice to the lease, holds the deposit", async () => {
    application.findOneAndUpdate.mockReturnValue(
      buildQuery({ _id: "app-1", applicantUserId: "m1", propertyId: "p1" }),
    );
    lease.findOne.mockReturnValue(buildQuery({ _id: "lease-1" }));
    invoice.updateOne.mockResolvedValue({ modifiedCount: 1 });

    expect(await completeMoveIn(paid)).toBe(true);
    expect(m.allocateUnit).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", unitId: "u1", rentAmount: 30_000 }),
    );
    expect(invoice.updateOne).toHaveBeenCalledWith(
      { _id: "inv-1" },
      { $set: expect.objectContaining({ leaseId: "lease-1" }) },
    );
    expect(deposit.updateOne).toHaveBeenCalledWith(
      { invoiceId: "inv-1" },
      { $set: expect.objectContaining({ status: "held", paidAmount: 30_000 }) },
    );
    expect(m.becomeTenant).toHaveBeenCalledWith("m1");
  });

  it("runs once: a second settlement finds it already moved in", async () => {
    application.findOneAndUpdate.mockReturnValue(buildQuery(null));
    expect(await completeMoveIn(paid)).toBe(false);
    expect(m.allocateUnit).not.toHaveBeenCalled();
  });

  it("if the unit can't be occupied, the application goes back to waiting", async () => {
    application.findOneAndUpdate.mockReturnValue(
      buildQuery({ _id: "app-1", applicantUserId: "m1", propertyId: "p1" }),
    );
    m.allocateUnit.mockRejectedValue(new Error("That unit is no longer vacant"));
    await expect(completeMoveIn(paid)).rejects.toThrow();
    expect(application.updateOne).toHaveBeenCalledWith(
      { _id: "app-1" },
      { $set: { "moveIn.status": "awaiting_payment", "moveIn.movedInAt": null } },
    );
  });
});

describe("cancelling a move-in", () => {
  it("not once money was paid on the move-in invoice", async () => {
    application.findOne.mockReturnValue(
      buildQuery({
        _id: "app-1",
        unitId: "u1",
        applicantUserId: "m1",
        moveIn: { invoiceId: "inv-1" },
      }),
    );
    invoice.findById.mockReturnValue(buildQuery({ amountPaid: 1_000, status: "pending" }));
    await expect(cancelMoveIn({ applicationId: "app-1", reason: "No answer" })).rejects.toThrow(
      /Money was paid/,
    );
  });

  it("releases the unit and voids the unpaid invoice", async () => {
    application.findOne.mockReturnValue(
      buildQuery({
        _id: "app-1",
        unitId: "u1",
        applicantUserId: "m1",
        moveIn: { invoiceId: "inv-1" },
      }),
    );
    invoice.findById.mockReturnValue(buildQuery({ amountPaid: 0, status: "pending" }));
    invoice.updateOne.mockResolvedValue({ modifiedCount: 1 });
    await cancelMoveIn({ applicationId: "app-1", reason: "No answer" });
    expect(invoice.updateOne).toHaveBeenCalledWith(
      { _id: "inv-1", amountPaid: 0 },
      { $set: expect.objectContaining({ status: "void" }) },
    );
    expect(unit.updateOne).toHaveBeenCalledWith(
      { _id: "u1", reservedForUserId: "m1" },
      { $set: { reservedForUserId: "", reservedUntil: null } },
    );
  });
});
