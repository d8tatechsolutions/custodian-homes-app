import { describe, expect, it } from "vitest";
import { formatDateIn } from "@/lib/i18n/dates";

// Wednesday 2 December 2026, 10:00 in Nairobi.
const AT = new Date("2026-12-02T07:00:00Z");
const NAIROBI = { timeZone: "Africa/Nairobi" } as const;

describe("formatDateIn", () => {
  it("writes Somali day and month names (browsers have none)", () => {
    expect(
      formatDateIn("so", AT, { ...NAIROBI, weekday: "long", day: "numeric", month: "long" }),
    ).toBe("Arbaco 2 Diseembar");
    expect(
      formatDateIn("so", AT, { ...NAIROBI, weekday: "short", day: "numeric", month: "short" }),
    ).toBe("Arb 2 Dis");
    expect(
      formatDateIn("so", AT, { ...NAIROBI, year: "numeric", month: "short", day: "numeric" }),
    ).toBe("2 Dis 2026");
  });

  it("keeps numbers and times as they are", () => {
    expect(
      formatDateIn("so", AT, {
        ...NAIROBI,
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }),
    ).toContain("10:00");
  });

  it("uses the time zone for the day, not the server's", () => {
    // 22:30 UTC on the 1st is the 2nd in Nairobi.
    const late = new Date("2026-12-01T22:30:00Z");
    expect(
      formatDateIn("so", late, { ...NAIROBI, weekday: "long", day: "numeric", month: "long" }),
    ).toBe("Arbaco 2 Diseembar");
  });

  it("Kiswahili and English use the platform's own names", () => {
    expect(formatDateIn("sw", AT, { ...NAIROBI, month: "long" })).toBe("Desemba");
    expect(formatDateIn("en", AT, { ...NAIROBI, month: "long" })).toBe("December");
  });
});
