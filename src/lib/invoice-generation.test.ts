import { describe, expect, it } from "vitest";
import {
  buildInvoiceForLease,
  generateForPeriod,
  type InvoiceLease,
  leaseDaysIn,
} from "@/lib/invoice-generation";
import { computeDueDate, rentDueDate } from "@/lib/invoicing";

function lease(overrides: Partial<InvoiceLease> = {}): InvoiceLease {
  return {
    _id: "l1",
    tenantId: "t1",
    propertyId: "p1",
    ownerId: "o1",
    rentAmount: 25000,
    frequency: "monthly",
    startDate: new Date(Date.UTC(2026, 0, 1)),
    status: "active",
    ...overrides,
  };
}

describe("buildInvoiceForLease", () => {
  it("emits an unnumbered pending draft with zero amountPaid", () => {
    const draft = buildInvoiceForLease(lease(), "2026-09", new Date("2026-09-01T00:00:00.000Z"));
    expect(draft).toMatchObject({
      invoiceNumber: "",
      tenantId: "t1",
      propertyId: "p1",
      leaseId: "l1",
      ownerId: "o1",
      period: "2026-09",
      amountDue: 25000,
      amountPaid: 0,
      status: "pending",
    });
  });

  it("bills each month at the rent in force that month (TEN-2)", () => {
    const changed = lease({
      rentChanges: [
        { fromAmount: 25000, toAmount: 28000, effectivePeriod: "2026-10", status: "scheduled" },
      ],
    });
    const now = new Date("2026-09-01T00:00:00.000Z");
    expect(buildInvoiceForLease(changed, "2026-09", now).amountDue).toBe(25000);
    expect(buildInvoiceForLease(changed, "2026-10", now).amountDue).toBe(28000);
  });

  it("keeps the cents of a dollar rent (2026-12-11)", () => {
    const usd = lease({ rentAmount: 384.12, currency: "USD" });
    expect(buildInvoiceForLease(usd, "2026-09", new Date()).amountDue).toBe(384.12);
    const quarterly = { ...usd, frequency: "quarterly" as const };
    expect(buildInvoiceForLease(quarterly, "2026-09", new Date()).amountDue).toBe(1152.36);
  });

  it("uses the lease rentAmount as amountDue", () => {
    const draft = buildInvoiceForLease(lease({ rentAmount: 45000 }), "2026-09", new Date());
    expect(draft.amountDue).toBe(45000);
  });

  it("assigns the lease id from _id", () => {
    const draft = buildInvoiceForLease(lease({ _id: "abc123" }), "2026-09", new Date());
    expect(draft.leaseId).toBe("abc123");
  });

  it("assigns the lease id from id when _id is absent", () => {
    const draft = buildInvoiceForLease(
      lease({ _id: undefined, id: "by-id" }),
      "2026-09",
      new Date(),
    );
    expect(draft.leaseId).toBe("by-id");
  });

  it("computes dueDate as the 5th of the next month and issues at now", () => {
    const now = new Date("2026-09-15T12:00:00.000Z");
    const draft = buildInvoiceForLease(lease(), "2026-09", now);
    expect(draft.dueDate.toISOString()).toBe(computeDueDate("2026-09").toISOString());
    expect(draft.issuedAt).toBe(now);
  });

  it("inclusive unit: amountDue is the collected rent, split into rent + service charge", () => {
    const draft = buildInvoiceForLease(lease(), "2026-09", new Date(), {
      total: 5000,
      breakdown: [{ itemId: "water", label: "Water", amount: 5000 }],
      rentIncludesServiceCharge: true,
      rentSharePercent: 80,
      serviceChargeSharePercent: 20,
    });
    expect(draft.amountDue).toBe(25000);
    expect(draft.rentAmount).toBe(20000);
    expect(draft.serviceChargeAmount).toBe(5000);
    expect(draft.rentAmount + draft.serviceChargeAmount).toBe(draft.amountDue);
    expect(draft.rentIncludesServiceCharge).toBe(true);
    expect(draft.serviceFeeItems).toEqual([]);
  });

  it("separate unit: amountDue is rent + service charge", () => {
    const draft = buildInvoiceForLease(lease(), "2026-09", new Date(), {
      total: 5000,
      breakdown: [
        { itemId: "water", label: "Water", amount: 5000 },
        { itemId: "garbage", label: "Garbage", amount: 500 },
      ],
      rentIncludesServiceCharge: false,
      rentSharePercent: 100,
      serviceChargeSharePercent: 0,
    });
    expect(draft.amountDue).toBe(30000);
    expect(draft.rentAmount).toBe(25000);
    expect(draft.serviceChargeAmount).toBe(5000);
    expect(draft.rentAmount + draft.serviceChargeAmount).toBe(draft.amountDue);
    expect(draft.rentIncludesServiceCharge).toBe(false);
    expect(draft.serviceFeeItems).toEqual([
      { itemId: "water", label: "Water", amount: 5000 },
      { itemId: "garbage", label: "Garbage", amount: 500 },
    ]);
  });

  it("no unit charge: service charge is zero and not inclusive", () => {
    const draft = buildInvoiceForLease(lease({ rentAmount: 45000 }), "2026-09", new Date());
    expect(draft.amountDue).toBe(45000);
    expect(draft.rentAmount).toBe(45000);
    expect(draft.serviceChargeAmount).toBe(0);
    expect(draft.rentIncludesServiceCharge).toBe(false);
    expect(draft.serviceFeeItems).toEqual([]);
  });
});

describe("generateForPeriod", () => {
  it("returns an empty plan for no leases", () => {
    const result = generateForPeriod({
      leases: [],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.toCreate).toEqual([]);
    expect(result.skipped).toEqual([]);
  });

  it("builds one draft per eligible lease-month", () => {
    const result = generateForPeriod({
      leases: [lease({ _id: "l1" }), lease({ _id: "l2", rentAmount: 12000 })],
      existing: [],
      period: "2026-09",
      now: new Date("2026-09-01T00:00:00.000Z"),
    });
    expect(result.toCreate).toHaveLength(2);
    expect(result.toCreate.map((d) => d.leaseId)).toEqual(["l1", "l2"]);
    expect(result.skipped).toEqual([]);
  });

  it("skips leases that already have an invoice for the period", () => {
    const result = generateForPeriod({
      leases: [lease({ _id: "l1" }), lease({ _id: "l2" })],
      existing: [{ leaseId: "l1" }],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.toCreate).toHaveLength(1);
    expect(result.skipped).toEqual([{ leaseId: "l1", reason: "already-generated" }]);
  });

  it("is idempotent: a second run over the same existing set creates nothing", () => {
    const leases = [lease({ _id: "l1" })];
    const first = generateForPeriod({ leases, existing: [], period: "2026-09", now: new Date() });
    const second = generateForPeriod({
      leases,
      existing: first.toCreate.map((d) => ({ leaseId: d.leaseId })),
      period: "2026-09",
      now: new Date(),
    });
    expect(first.toCreate).toHaveLength(1);
    expect(second.toCreate).toEqual([]);
    expect(second.skipped).toEqual([{ leaseId: "l1", reason: "already-generated" }]);
  });

  it("skips leases for owning tenants (owning tenants do not pay rent)", () => {
    const result = generateForPeriod({
      leases: [
        lease({ _id: "l1", tenantType: "owning" }),
        lease({ _id: "l2", tenantType: "residential" }),
      ],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.toCreate).toHaveLength(1);
    expect(result.toCreate[0].leaseId).toBe("l2");
    expect(result.skipped).toEqual([{ leaseId: "l1", reason: "owning-tenant" }]);
  });

  it("bills a quarterly lease once a quarter, for its 3 months (INV-8)", () => {
    const quarterly = lease({ _id: "q1", frequency: "quarterly", rentAmount: 20000 });
    const october = generateForPeriod({
      leases: [quarterly],
      existing: [],
      period: "2026-10",
      now: new Date(),
    });
    expect(october.toCreate[0]).toMatchObject({ amountDue: 60000, months: 3 });
    // The quarter ends with the lease: only the months it covers are billed.
    const ending = buildInvoiceForLease(
      lease({ frequency: "quarterly", rentAmount: 20000, endDate: new Date("2026-11-30") }),
      "2026-10",
      new Date(),
    );
    expect(ending).toMatchObject({ amountDue: 40000, months: 2 });
    // Counted from billingFrom after the cycle changed.
    const moved = generateForPeriod({
      leases: [lease({ _id: "y1", frequency: "yearly", billingFrom: "2026-09" })],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(moved.toCreate[0]).toMatchObject({ amountDue: 300000, months: 12 });
  });

  it("skips non-monthly leases", () => {
    const result = generateForPeriod({
      leases: [lease({ _id: "l1", frequency: "quarterly" })],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.toCreate).toEqual([]);
    expect(result.skipped).toEqual([{ leaseId: "l1", reason: "non-monthly" }]);
  });

  it("skips leases with status ended", () => {
    const result = generateForPeriod({
      leases: [lease({ _id: "l1", status: "ended" })],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.skipped).toEqual([{ leaseId: "l1", reason: "ended" }]);
  });

  it("skips leases whose endDate is before the period start", () => {
    const result = generateForPeriod({
      leases: [lease({ _id: "l1", endDate: new Date(Date.UTC(2026, 7, 31)) })],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.skipped).toEqual([{ leaseId: "l1", reason: "ended" }]);
  });

  it("includes a lease whose endDate falls exactly on the period end", () => {
    const periodEnd = new Date(Date.UTC(2026, 8, 30, 23, 59, 59, 999));
    const result = generateForPeriod({
      leases: [lease({ _id: "l1", endDate: periodEnd })],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.toCreate).toHaveLength(1);
    expect(result.skipped).toEqual([]);
  });

  it("excludes a lease whose endDate is the day before the period start", () => {
    const before = new Date(Date.UTC(2026, 7, 31, 23, 59, 59, 999));
    const result = generateForPeriod({
      leases: [lease({ _id: "l1", endDate: before })],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.toCreate).toEqual([]);
    expect(result.skipped).toEqual([{ leaseId: "l1", reason: "ended" }]);
  });

  it("skips future leases that start after the period end", () => {
    const result = generateForPeriod({
      leases: [lease({ _id: "l1", startDate: new Date(Date.UTC(2026, 9, 1)) })],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.skipped).toEqual([{ leaseId: "l1", reason: "future" }]);
  });

  it("includes a lease that started exactly on the period start", () => {
    const periodStart = new Date(Date.UTC(2026, 8, 1));
    const result = generateForPeriod({
      leases: [lease({ _id: "l1", startDate: periodStart })],
      existing: [],
      period: "2026-09",
      now: new Date(),
    });
    expect(result.toCreate).toHaveLength(1);
  });

  it("handles a December to January rollover invoicing the January period", () => {
    const result = generateForPeriod({
      leases: [lease({ _id: "l1" })],
      existing: [],
      period: "2027-01",
      now: new Date(Date.UTC(2027, 0, 2)),
    });
    expect(result.toCreate).toHaveLength(1);
    expect(result.toCreate[0].period).toBe("2027-01");
    expect(result.toCreate[0].dueDate.toISOString()).toBe("2027-02-05T00:00:00.000Z");
  });

  it("invoices a leap February with a 5th-of-March due date", () => {
    const result = generateForPeriod({
      leases: [lease({ _id: "l1" })],
      existing: [],
      period: "2028-02",
      now: new Date(Date.UTC(2028, 1, 3)),
    });
    expect(result.toCreate).toHaveLength(1);
    expect(result.toCreate[0].dueDate.toISOString()).toBe("2028-03-05T00:00:00.000Z");
  });
});

describe("due day and part months (INV-1, INV-2)", () => {
  const now = new Date("2026-09-01T00:00:00.000Z");

  it("rent is due on the property’s day of the same month, never before the lease starts", () => {
    expect(rentDueDate("2026-09", 1)).toEqual(new Date("2026-09-01T00:00:00.000Z"));
    expect(rentDueDate("2026-09", 28)).toEqual(new Date("2026-09-28T00:00:00.000Z"));
    // Out-of-range days are kept to 1..28.
    expect(rentDueDate("2026-02", 31)).toEqual(new Date("2026-02-28T00:00:00.000Z"));
    expect(rentDueDate("2026-09", 5, new Date("2026-09-17T10:00:00.000Z"))).toEqual(
      new Date("2026-09-17T00:00:00.000Z"),
    );
    const draft = buildInvoiceForLease(lease(), "2026-09", now, null, {
      dueDay: 10,
      prorate: false,
    });
    expect(draft.dueDate).toEqual(new Date("2026-09-10T00:00:00.000Z"));
  });

  it("days covered in a month", () => {
    expect(leaseDaysIn({ startDate: new Date("2026-09-21") }, "2026-09")).toEqual({
      days: 10,
      ofDays: 30,
    });
    expect(
      leaseDaysIn(
        { startDate: new Date("2026-01-01"), endDate: new Date("2026-09-10") },
        "2026-09",
      ),
    ).toEqual({ days: 10, ofDays: 30 });
    expect(leaseDaysIn({ startDate: new Date("2026-01-01") }, "2026-09")).toEqual({
      days: 30,
      ofDays: 30,
    });
  });

  it("a part month is charged by the day only when the property says so", () => {
    const movedIn = lease({ startDate: new Date("2026-09-21T00:00:00.000Z"), rentAmount: 30000 });
    const full = buildInvoiceForLease(movedIn, "2026-09", now, null, {
      dueDay: 5,
      prorate: false,
    });
    expect(full.amountDue).toBe(30000);
    expect(full.partMonth).toBeNull();

    const part = buildInvoiceForLease(movedIn, "2026-09", now, null, { dueDay: 5, prorate: true });
    expect(part.amountDue).toBe(10000);
    expect(part.partMonth).toEqual({ days: 10, ofDays: 30 });
  });

  it("an itemized service fee is charged for the same days", () => {
    const movedIn = lease({ startDate: new Date("2026-09-16T00:00:00.000Z"), rentAmount: 30000 });
    const fee = {
      total: 3000,
      breakdown: [
        { itemId: "a", label: "Garbage", amount: 1000 },
        { itemId: "b", label: "Security", amount: 2000 },
      ],
      rentIncludesServiceCharge: false,
      rentSharePercent: 100,
      serviceChargeSharePercent: 0,
    };
    const part = buildInvoiceForLease(movedIn, "2026-09", now, fee as never, {
      dueDay: 5,
      prorate: true,
    });
    // 15 of 30 days.
    expect(part.rentAmount).toBe(15000);
    expect(part.serviceChargeAmount).toBe(1500);
    expect(part.amountDue).toBe(16500);
    expect(part.serviceFeeItems.map((i) => i.amount)).toEqual([500, 1000]);
  });

  it("the planner uses each property’s terms", () => {
    const result = generateForPeriod({
      leases: [lease({ _id: "a", propertyId: "p1" }), lease({ _id: "b", propertyId: "p2" })],
      existing: [],
      period: "2026-09",
      now,
      termsByPropertyId: new Map([["p1", { dueDay: 1, prorate: false }]]),
    });
    expect(result.toCreate.map((d) => d.dueDate.toISOString().slice(0, 10))).toEqual([
      "2026-09-01",
      // No terms given: the older rule.
      computeDueDate("2026-09").toISOString().slice(0, 10),
    ]);
  });
});
