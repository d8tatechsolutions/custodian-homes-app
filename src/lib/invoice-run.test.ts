/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const helpers = vi.hoisted(() => ({
  applyCreditToInvoice: vi.fn(),
  reserveInvoiceNumbers: vi.fn(),
  loadServiceFeesForUnits: vi.fn(),
  loadBillingAccountLookup: vi.fn(),
  notifyLeaseExpiry: vi.fn(),
}));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/invoice-payments", () => ({
  applyCreditToInvoice: helpers.applyCreditToInvoice,
}));
vi.mock("@/lib/invoice-numbering", () => ({
  reserveInvoiceNumbers: helpers.reserveInvoiceNumbers,
}));
vi.mock("@/lib/service-fees", () => ({
  loadServiceFeesForUnits: helpers.loadServiceFeesForUnits,
}));
vi.mock("@/lib/billing-accounts", () => ({
  loadBillingAccountLookup: helpers.loadBillingAccountLookup,
  billingFieldsFromAccount: () => null,
}));
vi.mock("@/lib/notifications", () => ({
  DAY_IN_MS: 86_400_000,
  notifyLeaseExpiry: helpers.notifyLeaseExpiry,
}));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));

import { AUTO_INVOICES_FROM, generateInvoices, runAutomaticInvoices } from "@/lib/invoice-run";

const { invoice, lease, tenant, property } = getModelStubs();
const NOW = new Date("2026-12-01T03:00:00.000Z");

const leaseRow = (over: Record<string, unknown> = {}) => ({
  _id: "l1",
  tenantId: "t1",
  propertyId: "p1",
  ownerId: "o1",
  unitId: "",
  rentAmount: 20_000,
  frequency: "monthly",
  startDate: new Date("2026-01-01"),
  status: "active",
  ...over,
});

beforeEach(() => {
  resetModelStubs();
  for (const fn of Object.values(helpers)) fn.mockReset();
  helpers.loadServiceFeesForUnits.mockResolvedValue(new Map());
  helpers.loadBillingAccountLookup.mockResolvedValue({
    byAccountId: new Map(),
    byUnitId: new Map(),
    byOwnerId: new Map(),
  });
  helpers.reserveInvoiceNumbers.mockImplementation(
    async (_owner: string, _period: string, count: number) =>
      Array.from({ length: count }, (_, i) => `INV-${i + 1}`),
  );
  helpers.applyCreditToInvoice.mockResolvedValue({ applied: 0 });
  tenant.find.mockReturnValue(buildQuery([{ _id: "t1", type: "residential" }]));
  property.find.mockReturnValue(buildQuery([{ _id: "p1", billing: { dueDay: 1 } }]));
  invoice.find.mockReturnValue(buildQuery([]));
  invoice.aggregate.mockResolvedValue([{ _id: "t1", due: 30_000, paid: 12_000 }]);
  invoice.insertMany.mockImplementation(async (docs: Array<Record<string, unknown>>) =>
    docs.map((d, i) => ({ ...d, _id: `inv-${i + 1}` })),
  );
});

describe("the month's rent invoices (INV-1, INV-3, INV-6, PAY-8)", () => {
  it("due on the property's day, shows what was still owed, and uses credit", async () => {
    lease.find.mockReturnValue(buildQuery([leaseRow()]));
    const result = await generateInvoices({ leaseFilter: {}, period: "2026-12", now: NOW });
    expect(result).toEqual({ created: 1, skipped: 0, createdIds: ["inv-1"] });

    const [docs] = invoice.insertMany.mock.calls[0];
    expect(docs[0]).toMatchObject({
      invoiceNumber: "INV-1",
      amountDue: 20_000,
      broughtForward: 18_000,
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
    });
    // Only earlier months' open invoices count.
    expect(invoice.aggregate.mock.calls[0][0][0].$match).toMatchObject({
      tenantId: { $in: ["t1"] },
      period: { $lt: "2026-12" },
    });
    expect(helpers.applyCreditToInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ _id: "inv-1" }),
    );
  });

  it("only active leases, and a second run makes nothing new", async () => {
    lease.find.mockReturnValue(buildQuery([leaseRow()]));
    invoice.find.mockReturnValue(buildQuery([{ leaseId: "l1" }]));
    const result = await generateInvoices({
      leaseFilter: { ownerId: "o1" },
      period: "2026-12",
      now: NOW,
    });
    expect(lease.find).toHaveBeenCalledWith({ status: "active", ownerId: "o1" });
    expect(result).toEqual({ created: 0, skipped: 1, createdIds: [] });
    expect(invoice.insertMany).not.toHaveBeenCalled();
  });

  it("a credit that fails does not stop the run", async () => {
    lease.find.mockReturnValue(buildQuery([leaseRow(), leaseRow({ _id: "l2" })]));
    helpers.applyCreditToInvoice.mockRejectedValueOnce(new Error("busy"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await generateInvoices({ leaseFilter: {}, period: "2026-12", now: NOW });
    expect(result.created).toBe(2);
    expect(helpers.applyCreditToInvoice).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});

describe("automatic monthly invoices (INV-3)", () => {
  it("not before the first whole month after the release", async () => {
    const result = await runAutomaticInvoices(new Date("2026-12-10T03:00:00.000Z"));
    expect(result).toEqual({ skipped: `starts ${AUTO_INVOICES_FROM}` });
    expect(lease.find).not.toHaveBeenCalled();
  });

  it("every active lease, page by page", async () => {
    const ids = Array.from({ length: 300 }, (_, i) => ({
      _id: `id-${String(i).padStart(3, "0")}`,
    }));
    lease.find
      // page 1 (full), its generation, page 2 (short), its generation
      .mockReturnValueOnce(buildQuery(ids))
      .mockReturnValueOnce(buildQuery([]))
      .mockReturnValueOnce(buildQuery([{ _id: "id-300" }]))
      .mockReturnValueOnce(buildQuery([leaseRow({ _id: "id-300" })]));
    const result = await runAutomaticInvoices(new Date("2027-01-01T03:00:00.000Z"));
    expect(result).toEqual({ period: "2027-01", created: 1, skipped: 0 });
    // The second page starts after the last id of the first.
    expect(lease.find.mock.calls[2][0]).toEqual({ status: "active", _id: { $gt: "id-299" } });
  });
});
