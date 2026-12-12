import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { HOUSE_STYLE_STOREYS, HOUSE_STYLES } from "@/lib/building";
import { buildingBlock, detailPlans } from "@/lib/building-generator";
import {
  bulkStartSpec,
  furnishEveryHome,
  isOneHouse,
  MAIN_HOUSE_NAME,
  mainHouseBlock,
  mainHouseSummary,
  presetBlock,
  typePreset,
} from "@/lib/property-type-presets";
import {
  groupPropertyTypes,
  propertyTypeLabel,
  propertyTypeSetup,
  SEED_PROPERTY_TYPES,
} from "@/lib/property-types";
import {
  type PersistedBlock,
  propertyBlocksInput,
  structureProblems,
} from "@/lib/schemas/structure";
import { previewBlock } from "@/lib/structure-preview";
import { buildUnitInserts, validateBlockLayouts } from "@/lib/units";

/** What the create route does with the dialog's blocks. */
function create(blocks: unknown, purpose: "residential" | "commercial" | "office" = "residential") {
  const specs = propertyBlocksInput.parse(blocks);
  expect(validateBlockLayouts(specs, purpose)).toBeNull();
  expect(structureProblems(specs, purpose)).toEqual([]);
  const persisted = specs.map((block) => ({
    ...block,
    _id: new Types.ObjectId(),
    floors: block.floors.map((floor) => ({ ...floor, _id: new Types.ObjectId() })),
  })) as unknown as PersistedBlock[];
  return { specs, units: buildUnitInserts("p1", "o1", persisted, specs, purpose) };
}

describe("property types (client decision 2026-12-12)", () => {
  it("are the 15 approved types (Single rooms and Bedsitters apart), keeping Apartment, Villa and Bungalow", () => {
    expect(SEED_PROPERTY_TYPES.map((t) => t.key)).toEqual([
      "apartment",
      "single-rooms",
      "bedsitters",
      "serviced-apartments",
      "hostel",
      "bungalow",
      "maisonette",
      "villa",
      "townhouse",
      "mansion",
      "estate",
      "compound-houses",
      "commercial",
      "office-block",
      "mixed-use",
    ]);
    const old = SEED_PROPERTY_TYPES.filter((t) =>
      ["apartment", "villa", "bungalow"].includes(t.key),
    );
    expect(old.map((t) => [t.key, t.label, t.order])).toEqual([
      ["apartment", "Apartment", 0],
      ["bungalow", "Bungalow", 2],
      ["villa", "Villa", 1],
    ]);
    expect(propertyTypeLabel("office-block")).toBe("Office block");
  });

  it("a type's setup: the admin's choice, else the built-in's, else floors", () => {
    expect(propertyTypeSetup("villa")).toBe("house");
    expect(propertyTypeSetup("estate")).toBe("estate");
    expect(propertyTypeSetup("mixed-use")).toBe("commercial");
    expect(propertyTypeSetup("houseboat")).toBe("building");
    expect(propertyTypeSetup("houseboat", "house")).toBe("house");
    expect(propertyTypeSetup("villa", "nonsense")).toBe("house");
  });

  it("groups the type list by setup in the approved order, admin types last", () => {
    const types = [
      { key: "houseboat", setup: "house" as const, order: 20 },
      ...SEED_PROPERTY_TYPES,
    ];
    const groups = groupPropertyTypes(types);
    expect(groups.map((g) => g.setup)).toEqual(["building", "house", "estate", "commercial"]);
    expect(groups[1].types.map((t) => t.key)).toEqual([
      "bungalow",
      "maisonette",
      "villa",
      "townhouse",
      "mansion",
      "houseboat",
    ]);
  });
});

describe("type presets (preset, can switch)", () => {
  it("fill in the use and the house style", () => {
    expect(typePreset("commercial", "commercial").purpose).toBe("commercial");
    expect(typePreset("office-block", "commercial").purpose).toBe("office");
    expect(typePreset("apartment", "building").purpose).toBe("residential");
    expect(typePreset("mansion", "house").houseStyle).toBe("mansion");
    expect(typePreset("houseboat", "house").houseStyle).toBe("bungalow");
    expect(typePreset("serviced-apartments", "building").furnished).toBe(true);
  });

  it("a mansion is a house style that starts at 2 storeys", () => {
    expect(HOUSE_STYLES).toContain("mansion");
    expect(HOUSE_STYLE_STOREYS.mansion).toBe(2);
  });

  it("new blocks: floor letters for flats, single rooms, hostel beds", () => {
    expect(presetBlock(typePreset("apartment", "building"), 0).numbering).toBe("floor-letters");
    expect(presetBlock(typePreset("bedsitters", "building"), 0).floors[0].unitLayout).toBe(
      "bedsitter",
    );
    expect(presetBlock(typePreset("single-rooms", "building"), 1)).toMatchObject({
      name: "Block B",
      floors: [{ level: 0, unitLayout: "single" }],
    });
    expect(presetBlock(typePreset("hostel", "building"), 0).floors[0].bedsPerRoom).toBe(2);
    expect(presetBlock(null, 0)).toEqual({
      name: "Block A",
      rentOverride: null,
      floors: [{ level: 0, label: "", unitsPerFloor: 0, unitNames: [] }],
    });
  });

  it("mixed use: shops on the ground floor, homes on Floor 1", () => {
    const block = presetBlock(typePreset("mixed-use", "commercial"), 0);
    expect(block.floors.map((f) => [f.level, f.purpose])).toEqual([
      [0, "commercial"],
      [1, "residential"],
    ]);
    block.floors[0].unitsPerFloor = 2;
    block.floors[1].unitsPerFloor = 3;
    const { units } = create([block]);
    expect(units.map((u) => u.name)).toEqual(["GA", "GB", "1A", "1B", "1C"]);
    expect(units.map((u) => u.purpose ?? null)).toEqual([null, null, null, null, null]);
  });

  it("an estate starts as a row of houses (the houses generator)", () => {
    const block = presetBlock(typePreset("estate", "estate"), 0);
    expect(block.kind).toBe("houses");
    block.floors[0].unitsPerFloor = 4;
    expect(create([block]).units.map((u) => u.name)).toEqual([
      "House 1",
      "House 2",
      "House 3",
      "House 4",
    ]);
  });
});

describe("one-house setup", () => {
  it("makes one unit named Main house, its DSQ Main house-DSQ", () => {
    const block = mainHouseBlock("villa");
    expect(isOneHouse([block])).toBe(true);
    block.floors[0] = {
      ...block.floors[0],
      unitLayout: "4br",
      unitArea: 320,
      dsq: "separate",
      unitPlans: [{ baths: 2, ensuites: 1, kitchen: "closed", features: ["garden", "bathtub"] }],
    };
    const { specs, units } = create([block]);
    expect(units.map((u) => u.name)).toEqual([MAIN_HOUSE_NAME, "Main house-DSQ"]);
    const house = units[0];
    expect(house).toMatchObject({
      houseStyle: "villa",
      storeys: 2,
      layout: "4br",
      beds: 4,
      baths: 3,
      ensuites: 1,
      area: 320,
      kitchen: "closed",
      features: ["garden", "bathtub"],
    });
    const preview = previewBlock(specs[0] as never, "residential").floors[0];
    expect(preview.names).toEqual([MAIN_HOUSE_NAME]);
    expect(preview.dsqNames).toEqual(["Main house-DSQ"]);
    expect(mainHouseSummary(block)).toEqual({ beds: 4, baths: 3, area: 320 });
  });

  it("a house with a DSQ included stays one unit", () => {
    const block = mainHouseBlock("mansion");
    block.floors[0] = { ...block.floors[0], dsq: "included", houseStoreys: 3 };
    const { units } = create([block]);
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ name: MAIN_HOUSE_NAME, hasDsq: true, storeys: 3 });
  });

  it("is not a one-house setup once it holds more houses", () => {
    const block = mainHouseBlock("bungalow");
    block.floors[0].unitsPerFloor = 3;
    expect(isOneHouse([block])).toBe(false);
    expect(isOneHouse([])).toBe(false);
  });
});

describe("serviced apartments: every home furnished", () => {
  it("adds Furnished and keeps each home's own features", () => {
    const blocks = furnishEveryHome(
      [
        {
          name: "Block A",
          floors: [
            { level: 0, unitsPerFloor: 2, purpose: "commercial" },
            {
              level: 1,
              unitsPerFloor: 3,
              unitLayout: "single",
              unitPlans: [null, { layout: "1br", features: ["balcony"] }],
            },
            { level: 2, unitsPerFloor: 2, bedsPerRoom: 2 },
          ],
        },
      ],
      "residential",
    );
    const { units } = create(blocks);
    const features = Object.fromEntries(units.map((u) => [u.name, u.features]));
    expect(features.GA).toEqual([]);
    expect(features["1A"]).toEqual(["furnished", "shared_bathroom", "shared_toilet"]);
    expect(features["1B"]).toEqual(["balcony", "furnished"]);
    expect(features["1C"]).toEqual(["furnished", "shared_bathroom", "shared_toilet"]);
    expect(
      units.filter((u) => u.floorLevel === 2).every((u) => (u.features ?? []).length === 0),
    ).toBe(true);
  });
});

describe("Bulk generate is up to date with the types (2026-12-12)", () => {
  const start = (key: string, setup: Parameters<typeof typePreset>[1]) =>
    bulkStartSpec(typePreset(key, setup), "Block B");

  it("starts from the type's preset", () => {
    expect(bulkStartSpec(null, "Block A")).toMatchObject({ numbering: "letters", upperFloors: 4 });
    expect(start("apartment", "building").numbering).toBe("floor-letters");
    expect(start("single-rooms", "building").upper.layout).toBe("single");
    expect(start("bedsitters", "building").ground?.layout).toBe("bedsitter");
    expect(start("hostel", "building").upper.bedsPerRoom).toBe(2);
    expect(start("serviced-apartments", "building").upper.details).toEqual({
      features: ["furnished"],
    });
    expect(start("office-block", "commercial")).toMatchObject({
      ground: { use: "office" },
      upper: { use: "office" },
    });
    expect(start("mixed-use", "commercial")).toMatchObject({
      ground: { use: "commercial" },
      upper: { use: "residential" },
    });
    expect(start("mansion", "house")).toMatchObject({
      kind: "houses",
      houses: { style: "mansion", storeys: 2 },
    });
    expect(start("estate", "estate").houses?.style).toBe("bungalow");
  });

  it("every generated home gets the group's bathrooms, kitchen and features", () => {
    const spec = start("apartment", "building");
    spec.ground = null;
    spec.upperFloors = 2;
    spec.upper = {
      use: "residential",
      units: 3,
      layout: "3br",
      details: { baths: 1, ensuites: 1, kitchen: "open", features: ["balcony", "bathtub"] },
    };
    const { units } = create([buildingBlock(spec)]);
    expect(units.map((u) => u.name)).toEqual(["A1", "A2", "A3", "B1", "B2", "B3"]);
    for (const unit of units) {
      expect(unit).toMatchObject({
        beds: 3,
        baths: 2,
        ensuites: 1,
        kitchen: "open",
        features: ["balcony", "bathtub"],
      });
    }
  });

  it("without details, homes keep their type's defaults (single rooms share)", () => {
    const spec = start("single-rooms", "building");
    spec.ground = null;
    spec.upperFloors = 1;
    const block = buildingBlock(spec);
    expect(block.floors[0].unitPlans).toBeUndefined();
    const { units } = create([block]);
    expect(units[0]).toMatchObject({ baths: 0, features: ["shared_bathroom", "shared_toilet"] });
  });

  it("serviced apartments: generated homes are furnished; houses take details too", () => {
    const spec = start("serviced-apartments", "building");
    spec.upperFloors = 1;
    const { units } = create([buildingBlock(spec)]);
    expect(units.every((u) => (u.features ?? []).includes("furnished"))).toBe(true);

    const estate = start("estate", "estate");
    if (!estate.houses) throw new Error("houses expected");
    estate.houses = { ...estate.houses, count: 2, details: { ensuites: 1, kitchen: "closed" } };
    const houses = create([buildingBlock(estate)]).units;
    expect(houses.map((u) => [u.name, u.baths, u.ensuites, u.kitchen])).toEqual([
      ["House 1", 2, 1, "closed"],
      ["House 2", 2, 1, "closed"],
    ]);
  });

  it("plans are made only when a detail is set, one per home", () => {
    expect(detailPlans(null, 3)).toBeUndefined();
    expect(detailPlans({ baths: null, features: null }, 3)).toBeUndefined();
    expect(detailPlans({ baths: 99 }, 2)).toEqual([{ baths: 20 }, { baths: 20 }]);
  });
});
