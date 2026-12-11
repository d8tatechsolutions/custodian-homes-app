import { describe, expect, it } from "vitest";
import { forecastFrom } from "@/lib/crm/reports";

const NOW = new Date("2026-12-11T09:00:00Z");
const due = (dueDate: string, amount: number, paidAmount = 0) => ({
  number: 1,
  dueDate: new Date(dueDate),
  amount,
  paidAmount,
});

describe("sales forecast", () => {
  it("adds up what is still to be paid in the next six months", () => {
    const f = forecastFrom(
      [due("2027-01-15", 500_000, 200_000), due("2027-01-20", 100_000), due("2028-01-01", 999)],
      new Map(),
      [],
      NOW,
    );
    expect(f.months).toHaveLength(6);
    expect(f.months.find((m) => m.month === "2027-01")?.expected).toBe(400_000);
    expect(f.expectedTotal).toBe(400_000);
  });

  it("guesses bookings only when enough leads have finished", () => {
    const few = forecastFrom(
      [],
      new Map([
        ["new", 10],
        ["won", 2],
        ["lost", 2],
      ]),
      [5],
      NOW,
    );
    expect(few).toMatchObject({ openLeads: 10, bookingRate: null, likelyValue: null });
    const many = forecastFrom(
      [],
      new Map([
        ["new", 10],
        ["held", 10],
        ["won", 3],
        ["booked", 2],
        ["lost", 15],
      ]),
      [4_000_000, 6_000_000],
      NOW,
    );
    expect(many).toMatchObject({
      openLeads: 20,
      bookingRate: 0.25,
      likelyBookings: 5,
      likelyValue: 25_000_000,
    });
  });
});
