import { describe, expect, it } from "vitest";
import {
  bookableDates,
  DEFAULT_VISIT_HOURS,
  isBookableStart,
  isReserved,
  isValidVisitHours,
  localDate,
  notReservedFilter,
  slotsOn,
  VISIT_MAX_AHEAD_DAYS,
  visitHoursOf,
} from "@/lib/visits";
import { Visit } from "@/models/Visit";

// Monday 2026-12-07, 08:00 in Nairobi (05:00 UTC).
const MONDAY_8AM = new Date("2026-12-07T05:00:00Z");

describe("visiting hours", () => {
  it("defaults to Monday–Saturday, 09:00–17:00", () => {
    expect(visitHoursOf(null)).toEqual(DEFAULT_VISIT_HOURS);
    expect(visitHoursOf({ days: [9], from: "09:00", to: "17:00" })).toEqual(DEFAULT_VISIT_HOURS);
  });

  it("accepts only times on the hour or half hour, at least one slot long", () => {
    expect(isValidVisitHours({ days: [1], from: "09:00", to: "09:30" })).toBe(true);
    expect(isValidVisitHours({ days: [1], from: "09:30", to: "18:00" })).toBe(true);
    // Off the shared grid: a 09:15 start could overlap a 09:00 one.
    expect(isValidVisitHours({ days: [1], from: "09:15", to: "17:00" })).toBe(false);
    expect(isValidVisitHours({ days: [1], from: "09:00", to: "16:45" })).toBe(false);
    expect(isValidVisitHours({ days: [1], from: "09:00", to: "09:00" })).toBe(false);
    expect(isValidVisitHours({ days: [1], from: "17:00", to: "09:00" })).toBe(false);
    expect(isValidVisitHours({ days: [7], from: "09:00", to: "17:00" })).toBe(false);
    expect(isValidVisitHours({ days: "1", from: "09:00", to: "17:00" })).toBe(false);
  });

  it("removes repeated days", () => {
    expect(visitHoursOf({ days: [3, 1, 3], from: "10:00", to: "12:00" }).days).toEqual([1, 3]);
  });
});

describe("slots", () => {
  it("lays 30-minute slots inside the hours, in Nairobi time", () => {
    const slots = slotsOn("2026-12-07", DEFAULT_VISIT_HOURS);
    expect(slots).toHaveLength(16);
    expect(slots[0].toISOString()).toBe("2026-12-07T06:00:00.000Z"); // 09:00 EAT
    expect(slots.at(-1)?.toISOString()).toBe("2026-12-07T13:30:00.000Z"); // 16:30 EAT
  });

  it("has no slots on a closed day or a malformed date", () => {
    expect(slotsOn("2026-12-06", DEFAULT_VISIT_HOURS)).toEqual([]); // Sunday
    expect(slotsOn("not-a-date", DEFAULT_VISIT_HOURS)).toEqual([]);
  });

  it("every slot of every valid schedule starts on :00 or :30", () => {
    const hours = { days: [0, 1, 2, 3, 4, 5, 6], from: "06:30", to: "21:00" };
    for (const s of slotsOn("2026-12-09", hours)) expect([0, 30]).toContain(s.getUTCMinutes());
  });

  it("reads dates in Nairobi time", () => {
    // 22:30 UTC on the 6th is 01:30 on the 7th in Nairobi.
    expect(localDate(new Date("2026-12-06T22:30:00Z"))).toBe("2026-12-07");
  });
});

describe("bookable times", () => {
  it("needs two hours' notice", () => {
    // 09:00 EAT is one hour away, 10:00 is exactly two.
    expect(isBookableStart(new Date("2026-12-07T06:00:00Z"), DEFAULT_VISIT_HOURS, MONDAY_8AM)).toBe(
      false,
    );
    expect(isBookableStart(new Date("2026-12-07T07:00:00Z"), DEFAULT_VISIT_HOURS, MONDAY_8AM)).toBe(
      true,
    );
  });

  it("rejects times off the grid, outside the hours or too far ahead", () => {
    const at = (iso: string) => isBookableStart(new Date(iso), DEFAULT_VISIT_HOURS, MONDAY_8AM);
    expect(at("2026-12-07T07:15:00Z")).toBe(false);
    expect(at("2026-12-07T14:00:00Z")).toBe(false); // 17:00, closing time
    expect(at("2026-12-13T07:00:00Z")).toBe(false); // Sunday
    expect(at("2027-01-30T07:00:00Z")).toBe(false);
    expect(at("garbage")).toBe(false);
  });

  it("offers today first and nothing past 30 days", () => {
    const dates = bookableDates(DEFAULT_VISIT_HOURS, MONDAY_8AM);
    expect(dates[0]).toBe("2026-12-07");
    expect(dates).not.toContain("2026-12-13");
    const last = new Date(`${dates.at(-1)}T00:00:00Z`).getTime();
    expect(last - Date.UTC(2026, 11, 7)).toBeLessThanOrEqual(VISIT_MAX_AHEAD_DAYS * 86_400_000);
  });
});

describe("reservations", () => {
  it("are off the market only while running", () => {
    const now = new Date("2026-12-07T00:00:00Z");
    expect(isReserved({ reservedUntil: "2026-12-08T00:00:00Z" }, now)).toBe(true);
    expect(isReserved({ reservedUntil: "2026-12-06T00:00:00Z" }, now)).toBe(false);
    expect(isReserved({ reservedUntil: null }, now)).toBe(false);
    expect(notReservedFilter(now)).toEqual({
      $or: [{ reservedUntil: null }, { reservedUntil: { $lte: now } }],
    });
  });
});

describe("double booking is refused by the database", () => {
  it("has a unique index per host, unit and tenant on booked visits", () => {
    const unique = Visit.schema
      .indexes()
      .filter(([, options]) => options?.unique)
      .map(([fields, options]) => [
        Object.keys(fields).join("+"),
        options?.partialFilterExpression,
      ]);
    expect(unique).toEqual([
      ["hostUserId+startsAt", { status: "booked" }],
      ["unitKey+startsAt", { status: "booked" }],
      ["tenantUserId+startsAt", { status: "booked" }],
    ]);
  });
});
