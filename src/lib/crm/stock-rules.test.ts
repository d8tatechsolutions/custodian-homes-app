import { describe, expect, it } from "vitest";
import {
  buildPlan,
  countStates,
  discountedPrice,
  effectiveState,
  PlanError,
  paidPercent,
  reviseSchedule,
  typologyTable,
} from "@/lib/crm/stock-rules";

const NOW = new Date("2026-12-10T09:00:00Z");

describe("holds expire by time (decision: 48 hours, no job needed)", () => {
  it("a running hold is held; a hold that ran out is available", () => {
    expect(
      effectiveState({ saleStatus: "held", hold: { until: new Date("2026-12-11T09:00Z") } }, NOW),
    ).toBe("held");
    expect(
      effectiveState({ saleStatus: "held", hold: { until: new Date("2026-12-10T08:59Z") } }, NOW),
    ).toBe("available");
    expect(effectiveState({ saleStatus: "held", hold: null }, NOW)).toBe("available");
    expect(effectiveState({ saleStatus: "sold" }, NOW)).toBe("sold");
  });
});

describe("grid totals and typology are counted from the units", () => {
  it("counts each state", () => {
    expect(
      countStates(["available", "held", "reserved", "sold", "sold", "blocked", "allocated"]),
    ).toEqual({
      total: 7,
      available: 1,
      held: 1,
      booked: 1,
      sold: 2,
      offSale: 1,
      allocated: 1,
    });
  });

  it("groups by unit type with price ranges", () => {
    const table = typologyTable([
      { type: "2 bedrooms", state: "available", price: 9_000_000 },
      { type: "2 bedrooms", state: "sold", price: 9_500_000 },
      { type: "1 bedroom", state: "available", price: 6_000_000 },
    ]);
    expect(table.map((r) => r.type)).toEqual(["1 bedroom", "2 bedrooms"]);
    expect(table[1]).toMatchObject({ total: 2, sold: 1, minPrice: 9_000_000, maxPrice: 9_500_000 });
  });
});

describe("payment plans", () => {
  const start = new Date("2026-12-10T00:00:00Z");

  it("instalments add up exactly with the deposit first", () => {
    const rows = buildPlan(
      {
        price: 10_000_000,
        deposit: { kind: "percent", value: 10 },
        planType: "instalments",
        instalments: 3,
        everyMonths: 1,
      },
      start,
    );
    expect(rows[0]).toMatchObject({ number: 0, label: "Deposit", amount: 1_000_000 });
    expect(rows).toHaveLength(4);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(10_000_000);
    expect(rows[1].dueDate.toISOString().slice(0, 10)).toBe("2027-01-10");
  });

  it("construction stages must add up to 100% and name each payment", () => {
    const rows = buildPlan(
      {
        price: 1_000_001,
        deposit: { kind: "fixed", value: 1 },
        planType: "stages",
        stages: [
          { label: "Foundation", percent: 30 },
          { label: "Roof", percent: 30 },
          { label: "Finishes", percent: 40 },
        ],
      },
      start,
    );
    expect(rows.map((r) => r.label)).toEqual(["Deposit", "Foundation", "Roof", "Finishes"]);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBeCloseTo(1_000_001, 2);
    expect(() =>
      buildPlan(
        {
          price: 100,
          deposit: { kind: "fixed", value: 10 },
          planType: "stages",
          stages: [{ label: "A", percent: 50 }],
        },
        start,
      ),
    ).toThrow(PlanError);
  });

  it("cash and bank plans have one balance payment", () => {
    const bank = buildPlan(
      { price: 5_000_000, deposit: { kind: "percent", value: 10 }, planType: "bank" },
      start,
    );
    expect(bank).toHaveLength(2);
    expect(bank[1]).toMatchObject({ label: "Finance balance", amount: 4_500_000 });
  });

  it("a revised schedule keeps paid amounts and must cover what is owed", () => {
    const current = [
      { number: 0, dueDate: start, amount: 100, paidAmount: 100 },
      { number: 1, dueDate: start, amount: 100, paidAmount: 40 },
      { number: 2, dueDate: start, amount: 100, paidAmount: 0 },
    ];
    const next = reviseSchedule(current, [
      { dueDate: new Date("2027-03-01"), amount: 80 },
      { dueDate: new Date("2027-02-01"), amount: 80 },
    ]);
    expect(next.map((r) => [r.amount, r.paidAmount])).toEqual([
      [100, 100],
      [40, 40],
      [80, 0],
      [80, 0],
    ]);
    expect(next[2].dueDate.toISOString().slice(0, 7)).toBe("2027-02");
    expect(() => reviseSchedule(current, [{ dueDate: start, amount: 10 }])).toThrow(PlanError);
  });

  it("discounts and paid shares", () => {
    expect(discountedPrice(10_000_000, 5)).toBe(9_500_000);
    expect(paidPercent(10_000_000, 5_000_000)).toBe(50);
    expect(paidPercent(0, 10)).toBe(0);
  });
});
