import { describe, expect, it } from "vitest";
import {
  type BuildingSpec,
  buildingBlock,
  buildingCode,
  buildingFloors,
  buildingSpecProblems,
  describeBuilding,
} from "@/lib/building-generator";
import { structureProblems } from "@/lib/schemas/structure";
import { previewBlock } from "@/lib/structure-preview";

const spec = (patch: Partial<BuildingSpec> = {}): BuildingSpec => ({
  name: "Block A",
  numbering: "letters",
  prefix: "",
  basements: 0,
  basement: { use: "parking", units: 0 },
  ground: { use: "residential", units: 2 },
  mezzanine: null,
  upperFloors: 3,
  upper: { use: "residential", units: 4 },
  lowerUpper: null,
  top: null,
  duplex: false,
  ...patch,
});

const names = (s: BuildingSpec) => {
  const block = buildingBlock(s);
  const preview = previewBlock(block);
  return block.floors.map((f, i) => [f.level, preview.floors[i].names]);
};

describe("building generator", () => {
  it("states the building as architects do", () => {
    expect(buildingCode(spec({ basements: 2, upperFloors: 5 }))).toBe("B2 + G + 5");
    expect(
      buildingCode(
        spec({
          mezzanine: { use: "commercial", units: 2 },
          top: { kind: "penthouse", group: { use: "residential", units: 1 } },
        }),
      ),
    ).toBe("G + M + 3 + PH");
  });

  it("parking basements, shops on the ground floor and Floor 1, homes above", () => {
    const s = spec({
      basements: 2,
      ground: { use: "commercial", units: 6 },
      upperFloors: 4,
      lowerUpper: { use: "commercial", units: 6, upTo: 1 },
    });
    expect(buildingFloors(s).map((f) => [f.level, f.purpose, f.unitsPerFloor])).toEqual([
      [-2, "parking", 0],
      [-1, "parking", 0],
      [0, "commercial", 6],
      [1, "commercial", 6],
      [2, "residential", 4],
      [3, "residential", 4],
      [4, "residential", 4],
    ]);
    expect(structureProblems([buildingBlock(s)])).toEqual([]);
  });

  it("names units by letters or door numbers, with a prefix", () => {
    const s = spec({
      basements: 1,
      basement: { use: "commercial", units: 2 },
      mezzanine: { use: "office", units: 1 },
      upperFloors: 1,
      upper: { use: "residential", units: 2 },
      top: { kind: "penthouse", group: { use: "residential", units: 1 } },
    });
    expect(names(s)).toEqual([
      [-1, ["B1A", "B1B"]],
      [0, ["GA", "GB"]],
      [0.5, ["MA"]],
      [1, ["1A", "1B"]],
      [2, ["PHA"]],
    ]);
    expect(names({ ...s, numbering: "numbers", prefix: "A-" })).toEqual([
      [-1, ["A-B101", "A-B102"]],
      [0, ["A-G01", "A-G02"]],
      [0.5, ["A-M01"]],
      [1, ["A-101", "A-102"]],
      [2, ["A-PH01"]],
    ]);
  });

  it("gives each home floor its unit type and size", () => {
    const floors = buildingFloors(
      spec({ upper: { use: "residential", units: 3, layout: "2br", area: 80 } }),
    );
    expect(floors[1]).toMatchObject({ unitLayout: "2br", unitArea: 80 });
    // Shops and offices have a size but no bedrooms.
    const shops = buildingFloors(
      spec({ ground: { use: "commercial", units: 2, layout: "2br", area: 30 } }),
    );
    expect(shops[0]).toMatchObject({ unitLayout: null, unitArea: 30 });
  });

  it("duplexes only join upper home floors, never shops, the mezzanine or the top level", () => {
    const floors = buildingFloors(
      spec({
        ground: { use: "commercial", units: 2 },
        upperFloors: 3,
        lowerUpper: { use: "office", units: 2, upTo: 1 },
        top: { kind: "penthouse", group: { use: "residential", units: 1 } },
        duplex: true,
      }),
    );
    expect(floors.map((f) => [f.level, f.duplex])).toEqual([
      [0, false],
      [1, false],
      [2, true],
      [3, false],
      [4, false],
    ]);
  });

  it("refuses descriptions that can't be built", () => {
    expect(buildingSpecProblems(spec({ basements: 6 }))).toContain("Basements: 0 to 5.");
    expect(
      buildingSpecProblems(spec({ ground: null, mezzanine: { use: "office", units: 1 } })),
    ).toContain("A mezzanine needs a ground floor below it.");
    expect(buildingSpecProblems(spec({ prefix: "TOO-LONG" }))).toHaveLength(1);
    expect(buildingSpecProblems(spec({ ground: null, upperFloors: 0, basements: 0 }))).toContain(
      "Add at least one level.",
    );
  });

  it("summarises the levels top first with their counts", () => {
    const summary = describeBuilding(spec({ basements: 1, upperFloors: 2 }));
    expect(summary.code).toBe("B1 + G + 2");
    expect(summary.units).toBe(2 + 4 * 2);
    expect(summary.lines.map((l) => l.range)).toEqual([
      "Floor 1 – Floor 2",
      "Ground floor",
      "Basement 1",
    ]);
  });
});
