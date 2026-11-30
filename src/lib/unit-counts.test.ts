/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));

import { unitCountsByProperty, withUnitCounts } from "@/lib/unit-counts";

const { unit } = getModelStubs();
const A = "a".repeat(24);
const B = "b".repeat(24);

describe("unit counts", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("skips the query when there are no ids", async () => {
    expect((await unitCountsByProperty([])).size).toBe(0);
    expect(unit.find).not.toHaveBeenCalled();
  });

  it("counts total and vacant units per property, once per id", async () => {
    unit.find.mockReturnValue(
      buildQuery([
        { propertyId: A, status: "available" },
        { propertyId: A, status: "occupied" },
        { propertyId: A, status: "available" },
        { propertyId: B, status: "maintenance" },
      ]),
    );
    const counts = await unitCountsByProperty([A, B, A, ""]);
    expect(unit.find).toHaveBeenCalledWith({ propertyId: { $in: [A, B] } });
    expect(counts.get(A)).toEqual({ unitsTotal: 3, unitsVacant: 2 });
    expect(counts.get(B)).toEqual({ unitsTotal: 1, unitsVacant: 0 });
  });

  it("adds only the two counts to each row; zero when a property has no units", async () => {
    unit.find.mockReturnValue(buildQuery([{ propertyId: A, status: "available" }]));
    const rows = await withUnitCounts([{ _id: A, title: "One" }, { _id: B }]);
    expect(rows).toEqual([
      { _id: A, title: "One", unitsTotal: 1, unitsVacant: 1 },
      { _id: B, unitsTotal: 0, unitsVacant: 0 },
    ]);
  });
});
