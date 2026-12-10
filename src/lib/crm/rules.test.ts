import { describe, expect, it } from "vitest";
import {
  commissionBalance,
  commissionPool,
  earnedRows,
  splitsReady,
  stepsReached,
} from "@/lib/crm/commission-rules";
import {
  automaticScore,
  leadScore,
  needsAlert,
  nextInTurn,
  readLeadSheet,
} from "@/lib/crm/lead-rules";
import {
  agingOf,
  allocatePayment,
  applyCredit,
  csvLine,
  latePenalty,
  monthKey,
  monthsFrom,
  owedOn,
  readStatement,
  receiptNumber,
} from "@/lib/crm/money-rules";

const DAY = 86_400_000;
const now = new Date("2026-12-10T09:00:00Z");

describe("lead rules", () => {
  it("scores from facts and recent contact", () => {
    expect(automaticScore({}, now)).toBe("cold");
    expect(automaticScore({ facts: { siteVisitAttended: true } }, now)).toBe("warm");
    expect(
      automaticScore(
        { facts: { siteVisitAttended: true, depositReady: true }, lastContactAt: now },
        now,
      ),
    ).toBe("hot");
    expect(
      automaticScore(
        { facts: { budgetConfirmed: true }, lastContactAt: new Date(now.getTime() - 8 * DAY) },
        now,
      ),
    ).toBe("cold");
  });

  it("lets the agent override the score", () => {
    expect(leadScore({ scoreOverride: "hot" }, now)).toEqual({
      score: "hot",
      automatic: "cold",
      overridden: true,
    });
    expect(leadScore({ scoreOverride: "" }, now).score).toBe("cold");
  });

  it("shares leads out in turn", () => {
    expect(nextInTurn(["b", "a", "c"], "")).toBe("a");
    expect(nextInTurn(["b", "a", "c"], "a")).toBe("b");
    expect(nextInTurn(["b", "a", "c"], "c")).toBe("a");
    expect(nextInTurn([], "a")).toBe("");
    expect(nextInTurn(["a", "b"], "gone")).toBe("a");
  });

  it("alerts only new, uncontacted leads past the hours, once", () => {
    const createdAt = new Date(now.getTime() - 25 * 3_600_000);
    expect(needsAlert({ stage: "new", createdAt }, 24, now)).toBe(true);
    expect(needsAlert({ stage: "new", createdAt }, 48, now)).toBe(false);
    expect(needsAlert({ stage: "contacted", createdAt }, 24, now)).toBe(false);
    expect(needsAlert({ stage: "new", createdAt, alertedAt: now }, 24, now)).toBe(false);
  });

  it("reads an imported sheet by its headers", () => {
    const { leads, skipped } = readLeadSheet([
      ["Full name", "Mobile", "Email", "Budget", "Notes"],
      ["Amina", "0712 345 678", "a@x.com", "KES 8,500,000", "2 bed"],
      ["", "0700000000", "", "", ""],
      [],
    ]);
    expect(skipped).toBe(1);
    expect(leads).toEqual([
      {
        name: "Amina",
        phone: "0712 345 678",
        email: "a@x.com",
        unitType: "",
        budget: 8_500_000,
        notes: "2 bed",
      },
    ]);
  });
});

describe("commission rules", () => {
  const steps = [
    { trigger: "booking" as const, paidPercent: 0, share: 50 },
    { trigger: "paid_percent" as const, paidPercent: 50, share: 50 },
  ];

  it("uses the broker's rate when a broker is credited, else the staff rate", () => {
    expect(commissionPool({ price: 10_000_000, brokerRatePercent: 3, staffRatePercent: 1 })).toBe(
      300_000,
    );
    expect(
      commissionPool({ price: 10_000_000, brokerRatePercent: null, staffRatePercent: 1 }),
    ).toBe(100_000);
    expect(
      commissionPool({ price: 10_000_000, brokerRatePercent: null, staffRatePercent: 0 }),
    ).toBe(0);
  });

  it("reaches steps by booking and by share paid", () => {
    expect(stepsReached(steps, { status: "confirmed", price: 100, paid: 10 })).toEqual([0]);
    expect(stepsReached(steps, { status: "confirmed", price: 100, paid: 50 })).toEqual([0, 1]);
    expect(stepsReached(steps, { status: "cancelled", price: 100, paid: 90 })).toEqual([]);
    expect(
      stepsReached([{ trigger: "sold", paidPercent: 0, share: 100 }], {
        status: "sold",
        price: 1,
        paid: 0,
      }),
    ).toEqual([0]);
  });

  it("needs shares adding to 100 with at most one broker", () => {
    expect(splitsReady([])).toBe(false);
    expect(splitsReady([{ userId: "a", kind: "staff", share: 100 }])).toBe(true);
    expect(
      splitsReady([
        { userId: "a", kind: "broker", share: 50 },
        { userId: "b", kind: "broker", share: 50 },
      ]),
    ).toBe(false);
    expect(splitsReady([{ userId: "a", kind: "staff", share: 90 }])).toBe(false);
  });

  it("splits each reached step by the shares", () => {
    const rows = earnedRows(
      300_000,
      [
        { userId: "agent", kind: "staff", share: 40 },
        { userId: "broker", kind: "broker", share: 60 },
      ],
      steps,
      [0, 1],
    );
    expect(rows).toEqual([
      { userId: "agent", party: "staff", step: 0, amount: 60_000 },
      { userId: "broker", party: "broker", step: 0, amount: 90_000 },
      { userId: "agent", party: "staff", step: 1, amount: 60_000 },
      { userId: "broker", party: "broker", step: 1, amount: 90_000 },
    ]);
    expect(earnedRows(300_000, [], steps, [0])).toEqual([]);
  });

  it("balances earned against advances, payouts and clawbacks", () => {
    expect(
      commissionBalance([
        { type: "earned", amount: 100 },
        { type: "advance", amount: 20 },
        { type: "payout", amount: 30 },
        { type: "clawback", amount: 10 },
      ]),
    ).toEqual({ earned: 100, advances: 20, paid: 30, clawedBack: 10, owed: 40 });
  });
});

describe("money rules", () => {
  const plan = [
    { number: 0, dueDate: new Date("2026-10-01"), amount: 100, paidAmount: 100 },
    { number: 1, dueDate: new Date("2026-11-01"), amount: 100, paidAmount: 40 },
    { number: 2, dueDate: new Date("2026-12-01"), amount: 100, paidAmount: 0 },
    { number: 3, dueDate: new Date("2027-01-01"), amount: 100, paidAmount: 0 },
  ];

  it("pays the oldest open instalments first and refuses more than owed", () => {
    expect(owedOn(plan)).toBe(260);
    expect(allocatePayment(plan, 120)).toEqual([
      { number: 1, amount: 60 },
      { number: 2, amount: 60 },
    ]);
    expect(() => allocatePayment(plan, 261)).toThrow();
  });

  it("credits from the last unpaid instalment backwards, never touching paid parts", () => {
    const next = applyCredit(plan, 150);
    expect(next.map((i) => i.amount)).toEqual([100, 100, 50, 0]);
    expect(owedOn(next)).toBe(110);
    expect(() => applyCredit(plan, 300)).toThrow();
  });

  it("ages what is overdue", () => {
    const aging = agingOf(plan, now);
    expect(aging.d31_60).toBe(60);
    expect(aging.d1_30).toBe(100);
    expect(aging.current).toBe(100);
    expect(aging.total).toBe(160);
  });

  it("charges a late penalty only when switched on and past the grace days", () => {
    const row = plan[2];
    expect(latePenalty(row, { enabled: false, percent: 5, graceDays: 0 }, now)).toBe(0);
    expect(latePenalty(row, { enabled: true, percent: 5, graceDays: 14 }, now)).toBe(0);
    expect(latePenalty(row, { enabled: true, percent: 5, graceDays: 3 }, now)).toBe(5);
  });

  it("counts months in Nairobi time", () => {
    expect(monthKey(new Date("2026-11-30T22:00:00Z"))).toBe("2026-12");
    expect(monthsFrom(new Date("2026-11-15T00:00:00Z"), 3)).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
    ]);
  });

  it("numbers documents and writes safe CSV", () => {
    expect(receiptNumber("receipt", 12)).toBe("RCT-000012");
    expect(receiptNumber("credit_note", 3)).toBe("CRN-000003");
    expect(csvLine(["a,b", '"q"', "=SUM(A1)", 5, null])).toBe('"a,b","""q""",\'=SUM(A1),5,');
  });

  it("reads an M-Pesa statement's money in", () => {
    const lines = readStatement([
      ["Statement"],
      ["Receipt No.", "Completion Time", "Details", "Paid In", "Other Party Info", "A/C No."],
      [
        "SLK1AB2CD3",
        "2026-12-01 10:00:00",
        "Pay bill",
        "50,000.00",
        "254712345678 - JANE DOE",
        "A12",
      ],
      ["SLK1AB2CD4", "2026-12-01 11:00:00", "Withdraw", "", "", ""],
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      reference: "SLK1AB2CD3",
      amount: 50_000,
      phone: "254712345678",
      name: "JANE DOE",
      account: "A12",
    });
  });
});
