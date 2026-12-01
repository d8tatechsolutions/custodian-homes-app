import { describe, expect, it } from "vitest";
import { defaultFloorName, floorName, floorShortName } from "@/lib/floor-names";
import { structureProblems, structureUpdateInput } from "@/lib/schemas/structure";
import { defaultUnitName } from "@/lib/unit-naming";

describe("floor names", () => {
  it("ground floor, basements below, numbered floors above", () => {
    expect(defaultFloorName(0)).toBe("Ground floor");
    expect(defaultFloorName(-1)).toBe("Basement 1");
    expect(defaultFloorName(-3)).toBe("Basement 3");
    expect(defaultFloorName(4)).toBe("Floor 4");
    expect(floorShortName(-2)).toBe("B2");
    expect(floorShortName(0)).toBe("G");
  });

  it("the owner's own label wins", () => {
    expect(floorName(0, "Mezzanine")).toBe("Mezzanine");
    expect(floorName(-1, "  ")).toBe("Basement 1");
  });

  it("basement units never clash with ground-floor units", () => {
    expect(defaultUnitName(-1, 0)).toBe("B1A");
    expect(defaultUnitName(-2, 1)).toBe("B2B");
    expect(defaultUnitName(0, 0)).toBe("GA");
    expect(defaultUnitName(3, 2)).toBe("3C");
  });
});

describe("structure rules", () => {
  const block = (floors: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
    [{ name: "Block A", floors, ...extra }] as Parameters<typeof structureProblems>[0];

  it("a parking floor (or a parking block) holds no units", () => {
    expect(structureProblems(block([{ level: -1, purpose: "parking", unitsPerFloor: 3 }]))).toEqual(
      ["Block A, Basement 1 is parking, so it has no units. Set its units to 0."],
    );
    expect(
      structureProblems(block([{ level: 0, unitsPerFloor: 2 }], { purpose: "parking" })),
    ).toHaveLength(1);
    expect(structureProblems(block([{ level: -1, purpose: "parking", unitsPerFloor: 0 }]))).toEqual(
      [],
    );
  });

  it("one floor per level", () => {
    expect(
      structureProblems(
        block([
          { level: 0, unitsPerFloor: 1 },
          { level: 0, unitsPerFloor: 1 },
        ]),
      ),
    ).toEqual(["Block A, Ground floor is listed twice."]);
  });

  it("a duplex can't reach into a parking floor above", () => {
    const problems = structureProblems(
      block([
        { level: 0, unitsPerFloor: 2, duplex: true },
        { level: 1, purpose: "parking", unitsPerFloor: 0 },
      ]),
    );
    expect(problems[0]).toContain("can't reach into a parking floor above");
  });

  it("the server stores floors lowest first, whatever order they arrive in", () => {
    const parsed = structureUpdateInput.parse({
      blocks: [
        {
          name: "Block A",
          floors: [
            { level: 1, unitsPerFloor: 2 },
            { level: -1, unitsPerFloor: 0, purpose: "parking" },
            { level: 0, unitsPerFloor: 3, purpose: "commercial" },
          ],
        },
      ],
    });
    expect(parsed.blocks[0].floors.map((f) => f.level)).toEqual([-1, 0, 1]);
  });
});
