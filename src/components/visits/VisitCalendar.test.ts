import { describe, expect, it } from "vitest";
import { eatDay, monthGrid } from "@/components/visits/VisitCalendar";

describe("visit calendar", () => {
  it("uses East Africa's day", () => {
    expect(eatDay("2026-12-11T21:30:00Z")).toBe("2026-12-12");
    expect(eatDay("2026-12-11T20:30:00Z")).toBe("2026-12-11");
  });

  it("lays a month out in whole weeks from Monday", () => {
    const grid = monthGrid("2026-12");
    expect(grid.length % 7).toBe(0);
    // 1 December 2026 is a Tuesday.
    expect(grid.slice(0, 2)).toEqual(["", "2026-12-01"]);
    expect(grid.filter(Boolean)).toHaveLength(31);
  });
});
