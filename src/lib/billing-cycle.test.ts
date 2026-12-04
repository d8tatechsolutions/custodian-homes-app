import { describe, expect, it } from "vitest";
import { addMonths, cycleMonths, monthsBetween, startsCycle } from "@/lib/billing-cycle";

describe("billing cycles (INV-8)", () => {
  it("months arithmetic across years", () => {
    expect(addMonths("2026-11", 3)).toBe("2027-02");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(monthsBetween("2026-11", "2027-02")).toBe(3);
    expect(cycleMonths("half-yearly")).toBe(6);
    expect(cycleMonths(undefined)).toBe(1);
  });

  it("a cycle starts every N months from the lease start or billingFrom", () => {
    const start = new Date("2026-02-10T00:00:00.000Z");
    const quarterly = { frequency: "quarterly", startDate: start };
    expect(startsCycle(quarterly, "2026-02")).toBe(true);
    expect(startsCycle(quarterly, "2026-04")).toBe(false);
    expect(startsCycle(quarterly, "2026-05")).toBe(true);
    expect(startsCycle(quarterly, "2026-01")).toBe(false);
    expect(startsCycle({ ...quarterly, billingFrom: "2026-07" }, "2026-07")).toBe(true);
    expect(startsCycle({ frequency: "monthly", startDate: start }, "2026-09")).toBe(true);
  });
});
