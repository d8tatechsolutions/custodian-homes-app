import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { buildRentLookup, resolveUnitRent } from "@/lib/amounts";
import {
  commonBaths,
  UNIT_FEATURES,
  UNIT_LAYOUT_DEFAULTS,
  unitDetailLabels,
} from "@/lib/building";
import { defaultFloorName } from "@/lib/floor-names";
import { planStructureUpdate } from "@/lib/property-structure";
import {
  effectiveRent,
  type PersistedBlock,
  propertyBlocksInput,
  structureProblems,
  structureWarnings,
} from "@/lib/schemas/structure";
import { previewBlock } from "@/lib/structure-preview";
import { buildUnitInserts, validateBlockLayouts } from "@/lib/units";

/**
 * The client's sketch (2026-12-11, layout confirmed 2026-12-12): shops on the
 * ground floor (S1–S4), Floors 1–7 of homes named by floor letter (A1–A5 …
 * G1–G5). On every floor 1 and 2 are 2 bedroom without a balcony, 3 is
 * 1 bedroom, 4 and 5 are 2 bedroom with a balcony.
 */
const plans = [
  { layout: "2br" as const, features: [] },
  { layout: "2br" as const, features: [] },
  { layout: "1br" as const, features: [] },
  { layout: "2br" as const, features: ["balcony" as const], kitchen: "open" as const },
  { layout: "2br" as const, features: ["balcony" as const], kitchen: "closed" as const },
];

function clientBuilding() {
  return propertyBlocksInput.parse([
    {
      name: "Main",
      numbering: "floor-letters",
      floors: [
        { level: 0, purpose: "commercial", unitsPerFloor: 4, unitCode: "S" },
        ...[1, 2, 3, 4, 5, 6, 7].map((level) => ({
          level,
          purpose: "residential",
          unitsPerFloor: 5,
          unitPlans: plans,
        })),
      ],
    },
  ]);
}

/** What the create route saves: the same blocks with subdocument ids. */
function persist(specs: ReturnType<typeof propertyBlocksInput.parse>): PersistedBlock[] {
  return specs.map((block) => ({
    ...block,
    _id: new Types.ObjectId(),
    floors: block.floors.map((floor) => ({ ...floor, _id: new Types.ObjectId() })),
  })) as unknown as PersistedBlock[];
}

describe("the client's building", () => {
  it("is named S1–S4 and A1–G5, with each home's type, balcony and kitchen", () => {
    const specs = clientBuilding();
    expect(validateBlockLayouts(specs, "residential")).toBeNull();
    expect(structureProblems(specs, "residential")).toEqual([]);
    const units = buildUnitInserts("p1", "o1", persist(specs), specs, "residential");
    expect(units).toHaveLength(39);
    const names = units.map((u) => u.name);
    expect(names.slice(0, 9)).toEqual(["S1", "S2", "S3", "S4", "A1", "A2", "A3", "A4", "A5"]);
    expect(names).toContain("G5");
    const a = Object.fromEntries(units.map((u) => [u.name, u]));
    expect(a.A1.layout).toBe("2br");
    expect(a.A1.features).toEqual([]);
    expect(a.A3.layout).toBe("1br");
    expect(a.A3.beds).toBe(1);
    expect(a.D4.features).toEqual(["balcony"]);
    expect(a.D4.kitchen).toBe("open");
    expect(a.G5.kitchen).toBe("closed");
    expect(a.S1.layout).toBeNull();
  });

  it("the editor preview shows the same names", () => {
    const [block] = clientBuilding();
    const names = previewBlock(block as never, "residential").floors.flatMap((f) => f.names);
    expect(names.slice(0, 6)).toEqual(["S1", "S2", "S3", "S4", "A1", "A2"]);
  });

  it("rent by type: unit, floor, block, then type, then the property", () => {
    expect(effectiveRent(null, null, null, 20_000, 35_000)).toBe(35_000);
    expect(effectiveRent(null, 30_000, null, 20_000, 35_000)).toBe(30_000);
    const floorId = String(new Types.ObjectId());
    const property = {
      _id: "p1",
      price: 20_000,
      layoutRents: [{ layout: "1br", rent: 25_000 }],
      blocks: [{ _id: "b1", rentOverride: null, floors: [{ _id: floorId, rentOverride: 40_000 }] }],
    };
    const lookup = buildRentLookup([property]);
    expect(resolveUnitRent({ propertyId: "p1", blockId: "b1", layout: "1br" }, lookup)).toBe(
      25_000,
    );
    expect(
      resolveUnitRent({ propertyId: "p1", blockId: "b1", floorId, layout: "1br" }, lookup),
    ).toBe(40_000);
    expect(resolveUnitRent({ propertyId: "p1", blockId: "b1", layout: "2br" }, lookup)).toBe(
      20_000,
    );
  });
});

describe("levels around the ground floor", () => {
  it("lower ground, upper ground and mezzanine are real levels with their own names", () => {
    expect(defaultFloorName(-0.5)).toBe("Lower ground");
    expect(defaultFloorName(0.25)).toBe("Upper ground");
    const specs = propertyBlocksInput.parse([
      {
        name: "A",
        floors: [-1, -0.5, 0, 0.25, 0.5, 1].map((level) => ({ level, unitsPerFloor: 1 })),
      },
    ]);
    const names = buildUnitInserts("p", "o", persist(specs), specs).map((u) => u.name);
    expect(names).toEqual(["B1A", "LGA", "GA", "UGA", "MA", "1A"]);
    const letters = propertyBlocksInput.parse([
      {
        name: "A",
        numbering: "floor-letters",
        floors: [-1, -0.5, 0, 0.25, 0.5, 1, 2].map((level) => ({ level, unitsPerFloor: 1 })),
      },
    ]);
    expect(buildUnitInserts("p", "o", persist(letters), letters).map((u) => u.name)).toEqual([
      "B1-1",
      "LG1",
      "GF1",
      "UG1",
      "MZ1",
      "A1",
      "B1",
    ]);
  });

  it("a missing floor is a warning, not an error", () => {
    const blocks = [{ name: "A", floors: [{ level: 1 }, { level: 3 }] }];
    expect(structureWarnings(blocks)).toEqual([
      "A: Floor 2 is missing. Add it, or leave it out on purpose.",
    ]);
    expect(structureWarnings([{ name: "A", floors: [{ level: 0.5 }, { level: 1 }] }])[0]).toMatch(
      /without a ground floor/,
    );
    expect(structureWarnings([{ name: "A", floors: [{ level: -1 }, { level: 0 }] }])).toEqual([]);
  });
});

describe("duplex rules", () => {
  it("a whole-block duplex never overlaps: 1A-2A, 3A-4A", () => {
    const specs = propertyBlocksInput.parse([
      {
        name: "A",
        duplex: true,
        floors: [1, 2, 3, 4].map((level) => ({ level, unitsPerFloor: 1, upperFloorMode: "full" })),
      },
    ]);
    const names = buildUnitInserts("p", "o", persist(specs), specs).map((u) => u.name);
    expect(names).toEqual(["1A-2A", "3A-4A"]);
  });

  it("duplexes named with the floor letters: A1-B1", () => {
    const specs = propertyBlocksInput.parse([
      {
        name: "A",
        numbering: "floor-letters",
        floors: [
          { level: 1, unitsPerFloor: 2, duplex: true, upperFloorMode: "full" },
          { level: 2, unitsPerFloor: 2 },
        ],
      },
    ]);
    expect(buildUnitInserts("p", "o", persist(specs), specs).map((u) => u.name)).toEqual([
      "A1-B1",
      "A2-B2",
    ]);
  });

  it("a shop never runs up into homes", () => {
    const blocks = [
      {
        name: "A",
        floors: [
          { level: 0, purpose: "commercial" as const, duplex: true, unitsPerFloor: 2 },
          { level: 1, unitsPerFloor: 2 },
        ],
      },
    ];
    expect(structureProblems(blocks, "residential")[0]).toMatch(/another use/);
    // The block switch just leaves the shops single.
    const specs = propertyBlocksInput.parse([
      {
        name: "A",
        duplex: true,
        floors: [
          { level: 0, purpose: "commercial", unitsPerFloor: 1 },
          { level: 1, unitsPerFloor: 1 },
          { level: 2, unitsPerFloor: 1 },
        ],
      },
    ]);
    const names = buildUnitInserts("p", "o", persist(specs), specs, "residential").map(
      (u) => u.name,
    );
    expect(names).toEqual(["GA", "1A-2A", "2A"]);
  });

  it("a floor marked duplex on top is refused, not quietly single", () => {
    const specs = propertyBlocksInput.parse([
      { name: "A", floors: [{ level: 1, unitsPerFloor: 1, duplex: true }] },
    ]);
    expect(validateBlockLayouts(specs)).toMatch(/no floor above/);
  });

  it("a duplex can't skip a missing floor", () => {
    const blocks = [
      { name: "A", floors: [{ level: 1, duplex: true, unitsPerFloor: 1 }, { level: 3 }] },
    ];
    expect(structureProblems(blocks)[0]).toMatch(/missing floor/);
  });
});

describe("editing keeps the plans", () => {
  it("a new floor gets each home's type from its plan; existing names stay", () => {
    const specs = clientBuilding();
    const persisted = persist(specs);
    const created = buildUnitInserts("p", "o", persisted, specs, "residential");
    const existingUnits = created.map((u) => ({ ...u, _id: new Types.ObjectId() }));
    const next = specs.map((block, b) => ({
      ...block,
      id: String(persisted[b]._id),
      floors: [
        ...block.floors.map((floor, f) => ({ ...floor, id: String(persisted[b].floors[f]._id) })),
        { level: 8, purpose: "residential" as const, unitsPerFloor: 5, unitPlans: plans },
      ],
    }));
    const plan = planStructureUpdate({
      propertyId: "p",
      ownerId: "o",
      existingBlocks: persisted,
      existingUnits: existingUnits as never,
      specs: next as never,
      propertyPurpose: "residential",
    });
    expect(plan.unitDeletes).toEqual([]);
    expect(plan.unitCreates.map((u) => [u.name, u.layout])).toEqual([
      ["H1", "2br"],
      ["H2", "2br"],
      ["H3", "1br"],
      ["H4", "2br"],
      ["H5", "2br"],
    ]);
  });
});

describe("single rooms, bedsitters and studios on one floor (client 2026-12-12)", () => {
  it("a single room shares the bathroom and toilet unless its own plan says otherwise", () => {
    const specs = propertyBlocksInput.parse([
      {
        name: "Hostel wing",
        floors: [
          {
            level: 1,
            purpose: "residential",
            unitsPerFloor: 4,
            unitLayout: "single",
            unitPlans: [
              null,
              { layout: "single", features: [] },
              { layout: "bedsitter" },
              { layout: "studio", kitchen: "open" },
            ],
          },
        ],
      },
    ]);
    const inserts = buildUnitInserts("p", "o", persist(specs), specs, "residential");
    expect(inserts.map((u) => [u.layout, u.features, u.baths])).toEqual([
      ["single", ["shared_bathroom", "shared_toilet"], 0],
      ["single", [], 0],
      ["bedsitter", [], 1],
      ["studio", [], 1],
    ]);
  });
});

describe("bathrooms and en-suites (client 2026-12-12)", () => {
  it("homes start with 1 bathroom; a plan adds a master en-suite on top", () => {
    const specs = propertyBlocksInput.parse([
      {
        name: "Main",
        numbering: "floor-letters",
        floors: [
          {
            level: 1,
            purpose: "residential",
            unitsPerFloor: 4,
            unitLayout: "2br",
            unitPlans: [
              null,
              { ensuites: 1 },
              { layout: "3br", baths: 1, ensuites: 1 },
              { layout: "1br", ensuites: 3 },
            ],
          },
        ],
      },
    ]);
    const units = buildUnitInserts("p", "o", persist(specs), specs, "residential");
    expect(units.map((u) => [u.name, u.layout, u.beds, u.baths, u.ensuites])).toEqual([
      ["A1", "2br", 2, 1, 0],
      ["A2", "2br", 2, 2, 1],
      ["A3", "3br", 3, 2, 1],
      // Never more en-suites than bedrooms.
      ["A4", "1br", 1, 2, 1],
    ]);
  });

  it("describes en-suites and the bathtub in words, and has no old en-suite switch", () => {
    expect(unitDetailLabels({ kitchen: "closed", ensuites: 1, features: ["bathtub"] })).toEqual([
      "Closed kitchen",
      "Master en-suite",
      "Bathtub",
    ]);
    expect(unitDetailLabels({ ensuites: 2 })).toEqual(["2 en-suite bedrooms"]);
    expect(commonBaths({ baths: 2, ensuites: 1 })).toBe(1);
    expect((UNIT_FEATURES as readonly string[]).includes("ensuite")).toBe(false);
    expect(UNIT_LAYOUT_DEFAULTS["3br"]).toEqual({ beds: 3, baths: 1 });
  });
});
