import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import type { BlockInputPayload } from "@/hooks/use-properties";
import { unitKindLabel } from "@/lib/building";
import { type BuildingSpec, buildingBlock, describeBuilding } from "@/lib/building-generator";
import { defaultFloorName } from "@/lib/floor-names";
import { translate } from "@/lib/i18n";
import {
  type ExistingUnit,
  planStructureUpdate,
  StructureError,
  type StructurePlanInput,
} from "@/lib/property-structure";
import { type PersistedBlock, structureProblems } from "@/lib/schemas/structure";
import { countPreviewUnits, previewBlock } from "@/lib/structure-preview";
import { buildUnitInserts } from "@/lib/units";

const PROPERTY_ID = "64f000000000000000000001";
const OWNER_ID = "64f000000000000000000002";

type Spec = Parameters<typeof buildUnitInserts>[3][number];

/** Persist a spec the way the create route does (subdocument ids). */
function persist(spec: Spec): PersistedBlock {
  return {
    ...spec,
    _id: new Types.ObjectId(),
    floors: spec.floors.map((floor) => ({ ...floor, _id: new Types.ObjectId() })),
  } as unknown as PersistedBlock;
}

function create(spec: Spec) {
  const block = persist(spec);
  return { block, units: buildUnitInserts(PROPERTY_ID, OWNER_ID, [block], [spec]) };
}

const plan = (overrides: Partial<StructurePlanInput>) =>
  planStructureUpdate({
    propertyId: PROPERTY_ID,
    ownerId: OWNER_ID,
    existingBlocks: [],
    existingUnits: [],
    specs: [],
    ...overrides,
  });

describe("triplexes", () => {
  const spec: Spec = {
    name: "A",
    floors: [
      { level: 1, unitsPerFloor: 2, duplex: true, spanLevels: 3, upperFloorMode: "full" },
      { level: 2, unitsPerFloor: 2 },
      { level: 3, unitsPerFloor: 2 },
      { level: 4, unitsPerFloor: 2 },
    ],
  };

  it("names the unit after its lowest and highest floor and records every floor it reaches", () => {
    const { block, units } = create(spec);
    const triplexes = units.filter((u) => u.spanFloors === 3);
    expect(triplexes.map((u) => u.name)).toEqual(["1A-3A", "1B-3B"]);
    expect(triplexes[0].spanFloorIds).toEqual([
      String(block.floors[1]._id),
      String(block.floors[2]._id),
    ]);
    expect(triplexes[0].secondaryFloorId).toBe(String(block.floors[1]._id));
    // Floors 2 and 3 are taken by the triplexes; Floor 4 keeps its own units.
    expect(units.map((u) => u.name)).toEqual(["1A-3A", "1B-3B", "4A", "4B"]);
  });

  it("the preview shows the same names", () => {
    const preview = previewBlock(spec as BlockInputPayload);
    expect(preview.error).toBeNull();
    expect(preview.floors.map((f) => f.names)).toEqual([["1A-3A", "1B-3B"], [], [], ["4A", "4B"]]);
  });

  it("needs two floors above", () => {
    const preview = previewBlock({
      name: "A",
      floors: [
        { level: 1, unitsPerFloor: 1, unitNames: [] },
        { level: 2, unitsPerFloor: 1, duplex: true, spanLevels: 3, unitNames: [] },
        { level: 3, unitsPerFloor: 1, unitNames: [] },
      ],
    });
    expect(preview.floors[1].layout.hasFloorAbove).toBe(false);
  });

  it("can't reach into parking two floors up", () => {
    expect(
      structureProblems([
        {
          name: "A",
          floors: [
            { level: 1, unitsPerFloor: 1, duplex: true, spanLevels: 3 },
            { level: 2, unitsPerFloor: 1 },
            { level: 3, unitsPerFloor: 0, purpose: "parking" },
          ],
        },
      ]),
    ).toEqual([
      "A: triplexes on Floor 1 can't reach into a parking floor above. Turn duplex off for that floor.",
    ]);
  });

  it("a floor an occupied triplex reaches can't be removed", () => {
    const { block, units } = create(spec);
    const existingUnits: ExistingUnit[] = units.map((u, i) => ({
      ...u,
      _id: new Types.ObjectId(),
      status: i === 0 ? "occupied" : "available",
      tenantId: i === 0 ? ["t1"] : [],
    }));
    const floors = block.floors.filter((_, i) => i !== 2);
    expect(() =>
      plan({
        existingBlocks: [block],
        existingUnits,
        specs: [
          {
            id: String(block._id),
            name: "A",
            floors: floors.map((f) => ({
              id: String(f._id),
              level: f.level,
              unitsPerFloor: f.unitsPerFloor ?? 0,
            })),
          },
        ],
      }),
    ).toThrow(/duplex or triplex unit from a floor below/);
  });
});

describe("servant quarters (DSQ)", () => {
  it("included: each home carries it", () => {
    const { units } = create({
      name: "A",
      floors: [{ level: 1, unitsPerFloor: 2, dsq: "included", unitLayout: "3br" }],
    });
    expect(units).toHaveLength(2);
    expect(units.every((u) => u.hasDsq && u.layout === "3br" && u.beds === 3)).toBe(true);
  });

  it("separate: one DSQ unit per home, named after it", () => {
    const { units } = create({
      name: "A",
      floors: [{ level: 1, unitsPerFloor: 2, dsq: "separate" }],
    });
    expect(units.map((u) => u.name)).toEqual(["1A", "1A-DSQ", "1B", "1B-DSQ"]);
    const dsq = units.find((u) => u.name === "1A-DSQ");
    expect(dsq).toMatchObject({ layout: "dsq", dsqOf: "A", beds: 1, purpose: "residential" });
    expect(
      countPreviewUnits({
        name: "A",
        floors: [{ level: 1, unitsPerFloor: 2, unitNames: [], dsq: "separate" }],
      }),
    ).toBe(4);
  });

  it("switching to separate adds the DSQs; switching back removes the vacant ones", () => {
    const spec: Spec = { name: "A", floors: [{ level: 1, unitsPerFloor: 2 }] };
    const { block, units } = create(spec);
    const existingUnits: ExistingUnit[] = units.map((u) => ({ ...u, _id: new Types.ObjectId() }));
    const floor = block.floors[0];
    const edit = (dsq: "none" | "separate", existing: ExistingUnit[]) =>
      plan({
        existingBlocks: [block],
        existingUnits: existing,
        specs: [
          {
            id: String(block._id),
            name: "A",
            floors: [{ id: String(floor._id), level: 1, unitsPerFloor: 2, dsq }],
          },
        ],
      });

    const added = edit("separate", existingUnits);
    expect(added.unitCreates.map((u) => u.name)).toEqual(["1A-DSQ", "1B-DSQ"]);
    expect(added.unitDeletes).toEqual([]);

    const withDsqs: ExistingUnit[] = [
      ...existingUnits,
      ...added.unitCreates.map((u) => ({ ...u, _id: new Types.ObjectId() })),
    ];
    const removed = edit("none", withDsqs);
    expect(removed.unitCreates).toEqual([]);
    expect(removed.unitDeletes).toHaveLength(2);

    // An occupied DSQ stays until its tenant moves out.
    withDsqs[2] = { ...withDsqs[2], status: "occupied", tenantId: ["t1"] };
    expect(() => edit("none", withDsqs)).toThrow(StructureError);
  });

  it("removing a home removes its vacant DSQ", () => {
    const { block, units } = create({
      name: "A",
      floors: [{ level: 1, unitsPerFloor: 2, dsq: "separate" }],
    });
    const existingUnits: ExistingUnit[] = units.map((u) => ({ ...u, _id: new Types.ObjectId() }));
    const result = plan({
      existingBlocks: [block],
      existingUnits,
      specs: [
        {
          id: String(block._id),
          name: "A",
          floors: [{ id: String(block.floors[0]._id), level: 1, unitsPerFloor: 1 }],
        },
      ],
    });
    const gone = existingUnits.filter((u) => result.unitDeletes.includes(String(u._id)));
    expect(gone.map((u) => u.name).sort()).toEqual(["1B", "1B-DSQ"]);
  });
});

describe("hostel rooms", () => {
  it("lets each bed on its own, named by room and bed", () => {
    const { units } = create({
      name: "H",
      floors: [{ level: 1, unitsPerFloor: 6, bedsPerRoom: 3 }],
    });
    expect(units.map((u) => u.name)).toEqual(["1A-1", "1A-2", "1A-3", "1B-1", "1B-2", "1B-3"]);
    expect(units.every((u) => u.layout === "bedspace" && u.beds === 1)).toBe(true);
  });

  it("bed spaces must fill whole rooms, and hostel floors hold no duplexes", () => {
    expect(
      structureProblems([
        { name: "H", floors: [{ level: 1, unitsPerFloor: 5, bedsPerRoom: 2, duplex: true }] },
      ]),
    ).toEqual([
      "H, Floor 1 has rooms of 2 beds, so its bed spaces must be a multiple of 2.",
      "H, Floor 1 is hostel rooms and can't hold duplexes.",
    ]);
  });
});

describe("houses", () => {
  it("each house is one unit with its style and storeys", () => {
    const { units } = create({
      name: "Phase 1",
      kind: "houses",
      floors: [
        {
          level: 0,
          unitsPerFloor: 3,
          houseStyle: "maisonette",
          houseStoreys: 2,
          unitLayout: "4br",
          dsq: "included",
        },
      ],
    });
    expect(units.map((u) => u.name)).toEqual(["House 1", "House 2", "House 3"]);
    expect(units.every((u) => u.floorLabel === "Houses")).toBe(true);
    expect(units[0]).toMatchObject({
      houseStyle: "maisonette",
      storeys: 2,
      layout: "4br",
      hasDsq: true,
      spanFloors: 1,
    });
  });

  it('a prefix replaces "House "', () => {
    const { units } = create({
      name: "Villas",
      kind: "houses",
      unitPrefix: "V",
      floors: [{ level: 0, unitsPerFloor: 2, houseStyle: "villa" }],
    });
    expect(units.map((u) => u.name)).toEqual(["V1", "V2"]);
  });

  it("houses have one row at ground level and no duplexes", () => {
    expect(
      structureProblems([
        {
          name: "Estate",
          kind: "houses",
          floors: [
            { level: 0, unitsPerFloor: 2, duplex: true },
            { level: 1, unitsPerFloor: 2 },
          ],
        },
      ]),
    ).toEqual([
      "Estate is a group of houses, so it has one row at ground level.",
      "Estate: houses set their storeys instead of duplexes. Turn duplex off.",
    ]);
  });
});

describe("building generator: new types", () => {
  const base: BuildingSpec = {
    name: "Block A",
    numbering: "letters",
    prefix: "",
    basements: 0,
    basement: { use: "parking", units: 0 },
    ground: { use: "commercial", units: 2 },
    mezzanine: null,
    upperFloors: 6,
    upper: { use: "residential", units: 2 },
    lowerUpper: null,
    top: null,
    duplex: false,
  };

  it("triplexes take three home floors at a time", () => {
    const block = buildingBlock({ ...base, duplex: true, span: 3, upperFloorMode: "full" });
    expect(block.floors.filter((f) => f.duplex).map((f) => [f.level, f.spanLevels])).toEqual([
      [1, 3],
      [4, 3],
    ]);
    expect(structureProblems([block])).toEqual([]);
    const preview = previewBlock(block);
    expect(preview.floors.flatMap((f) => f.names)).toEqual([
      "GA",
      "GB",
      "1A-3A",
      "1B-3B",
      "4A-6A",
      "4B-6B",
    ]);
  });

  it("hostel floors and DSQs", () => {
    const summary = describeBuilding({
      ...base,
      upperFloors: 2,
      upper: { use: "residential", units: 8, bedsPerRoom: 4 },
      ground: { use: "residential", units: 2, layout: "2br", dsq: "separate" },
    });
    expect(summary.units).toBe(2 + 2 + 8 * 2);
    expect(summary.lines[0].detail).toBe("Homes · 8 beds per level · hostel, 4 beds per room");
    expect(summary.lines[1].detail).toBe("Homes · 2 per level · 2 bedroom · + 2 DSQ");
  });

  it("an estate of houses", () => {
    const spec: BuildingSpec = {
      ...base,
      name: "Phase 1",
      kind: "houses",
      houses: { count: 12, style: "townhouse", storeys: 3, layout: "3br", dsq: "included" },
    };
    const block = buildingBlock(spec);
    expect(block.kind).toBe("houses");
    expect(structureProblems([block])).toEqual([]);
    const summary = describeBuilding(spec);
    expect(summary.code).toBe("12 townhouses");
    expect(summary.units).toBe(12);
    expect(summary.lines[0].detail).toBe("Townhouse · 3 storeys · 3 bedroom · with DSQ");
  });
});

describe("words shown to people", () => {
  it("describes each unit in a few words", () => {
    expect(unitKindLabel({ layout: "3br", hasDsq: true, spanFloors: 2 })).toBe(
      "Duplex · 3 bedroom + DSQ",
    );
    expect(unitKindLabel({ houseStyle: "maisonette", storeys: 2, layout: "4br" })).toBe(
      "Maisonette · 2 storeys · 4 bedroom",
    );
    expect(unitKindLabel({ layout: null, spanFloors: 1 })).toBe("");
  });

  it("floor names and unit types follow the chosen language", () => {
    const t = (text: string, vars?: Record<string, string | number>) => translate("sw", text, vars);
    expect(defaultFloorName(0, null, t)).toBe("Ghorofa ya chini");
    expect(defaultFloorName(3, null, t)).toBe("Ghorofa ya 3");
    expect(defaultFloorName(-1, null, t)).toBe("Ghorofa ya chini ya ardhi 1");
    expect(unitKindLabel({ layout: "2br", hasDsq: true }, t)).toBe("Vyumba 2 vya kulala + DSQ");
    // English stays the default everywhere else.
    expect(defaultFloorName(-2)).toBe("Basement 2");
  });
});
