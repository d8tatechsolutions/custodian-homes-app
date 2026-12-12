import type { BlockInputPayload, FloorInputPayload } from "@/hooks/use-properties";
import { HOUSE_STYLE_STOREYS, type HouseStyle, type UnitFeature } from "@/lib/building";
import type { BuildingSpec, LevelGroup } from "@/lib/building-generator";
import type { UnitPurpose } from "@/lib/domain-enums";
import { floorUnitDetails } from "@/lib/floor-units";
import type { PropertySetup } from "@/lib/property-types";

/**
 * What a property type fills in when a property is added (client decision
 * 2026-12-12: "preset, can switch"). Only the starting values of the form and
 * of new blocks: the owner changes any of them, and nothing about saving,
 * units or rent works differently.
 */
export interface TypePreset {
  setup: PropertySetup;
  /** The property's use. */
  purpose: UnitPurpose;
  /** A house type's style (one-house setup). */
  houseStyle?: HouseStyle;
  /** Fields every floor of a new block starts with. */
  floor?: Partial<FloorInputPayload>;
  /** A new block's numbering. */
  numbering?: BlockInputPayload["numbering"];
  /** Mixed use: shops on the ground floor, homes on Floor 1. */
  mixed?: boolean;
  /** Serviced apartments: the "every home furnished" switch starts on. */
  furnished?: boolean;
}

const HOUSE_STYLE_OF: Record<string, HouseStyle> = {
  bungalow: "bungalow",
  maisonette: "maisonette",
  villa: "villa",
  townhouse: "townhouse",
  mansion: "mansion",
};

const BUILTIN_PRESETS: Record<string, Omit<TypePreset, "setup">> = {
  apartment: { purpose: "residential", numbering: "floor-letters" },
  "single-rooms": { purpose: "residential", floor: { unitLayout: "single" } },
  bedsitters: { purpose: "residential", floor: { unitLayout: "bedsitter" } },
  "serviced-apartments": { purpose: "residential", furnished: true },
  hostel: { purpose: "residential", floor: { bedsPerRoom: 2 } },
  commercial: { purpose: "commercial" },
  "office-block": { purpose: "office" },
  "mixed-use": { purpose: "residential", mixed: true },
};

/** The preset of a type: the built-in's own, else what its setup implies. */
export function typePreset(key: string, setup: PropertySetup): TypePreset {
  const own = BUILTIN_PRESETS[key];
  const houseStyle = setup === "house" ? (HOUSE_STYLE_OF[key] ?? "bungalow") : undefined;
  return {
    setup,
    purpose: own?.purpose ?? "residential",
    ...(houseStyle ? { houseStyle } : {}),
    ...(own?.floor ? { floor: own.floor } : {}),
    ...(own?.numbering ? { numbering: own.numbering } : {}),
    ...(own?.mixed ? { mixed: true } : {}),
    ...(own?.furnished ? { furnished: true } : {}),
  };
}

const blockName = (index: number) => `Block ${String.fromCharCode(65 + index)}`;

/** A row of houses, as the editor's "Houses" kind makes it. */
export function housesBlock(name: string, style: HouseStyle = "bungalow"): BlockInputPayload {
  return {
    name,
    rentOverride: null,
    kind: "houses",
    duplex: false,
    floors: [
      {
        level: 0,
        label: "",
        unitsPerFloor: 1,
        unitNames: [],
        special: null,
        duplex: null,
        unitDuplex: [],
        bedsPerRoom: 1,
        houseStyle: style,
        houseStoreys: HOUSE_STYLE_STOREYS[style],
      },
    ],
  };
}

/** The name of a one-house property's house (approved 2026-12-12). */
export const MAIN_HOUSE_NAME = "Main house";

/** One house on its own compound: one unit named "Main house" (its DSQ "Main house-DSQ"). */
export function mainHouseBlock(style: HouseStyle): BlockInputPayload {
  const block = housesBlock(MAIN_HOUSE_NAME, style);
  block.floors[0] = { ...block.floors[0], unitNames: [MAIN_HOUSE_NAME] };
  return block;
}

/** Whether blocks are just the one-house setup (one houses block, one house). */
export function isOneHouse(blocks: BlockInputPayload[]): boolean {
  return (
    blocks.length === 1 &&
    blocks[0].kind === "houses" &&
    blocks[0].floors.length === 1 &&
    blocks[0].floors[0].unitsPerFloor === 1
  );
}

/** The next block the editor adds for this type. */
export function presetBlock(preset: TypePreset | null, index: number): BlockInputPayload {
  const name = blockName(index);
  if (preset && (preset.setup === "house" || preset.setup === "estate")) {
    return housesBlock(name, preset.houseStyle ?? "bungalow");
  }
  const floor: FloorInputPayload = { level: 0, label: "", unitsPerFloor: 0, unitNames: [] };
  const block: BlockInputPayload = {
    name,
    rentOverride: null,
    floors: [{ ...floor, ...(preset?.floor ?? {}) }],
    ...(preset?.numbering ? { numbering: preset.numbering } : {}),
  };
  if (preset?.mixed) {
    block.floors = [
      { ...floor, purpose: "commercial" },
      { ...floor, level: 1, purpose: "residential" },
    ];
  }
  return block;
}

/**
 * Serviced apartments: every home saved with "Furnished" ticked, keeping what
 * each home already has (a single room still shares its bathroom and toilet).
 * Hostel floors and floors that hold no homes are left alone.
 */
export function furnishEveryHome(
  blocks: BlockInputPayload[],
  propertyPurpose: UnitPurpose,
): BlockInputPayload[] {
  return blocks.map((block) => ({
    ...block,
    floors: block.floors.map((floor) => {
      const purpose = floor.purpose ?? block.purpose ?? propertyPurpose;
      const hostel = block.kind !== "houses" && (floor.bedsPerRoom ?? 1) > 1;
      if (purpose !== "residential" || hostel || floor.unitsPerFloor <= 0) return floor;
      const plans = Array.from({ length: floor.unitsPerFloor }, (_, position) => {
        const plan = floor.unitPlans?.[position] ?? null;
        const features = floorUnitDetails(block, floor, position).features;
        const next: UnitFeature[] = features.includes("furnished")
          ? features
          : [...features, "furnished"];
        return { ...(plan ?? {}), features: next };
      });
      return { ...floor, unitPlans: plans };
    }),
  }));
}

/** Beds, bathrooms and size of the one house, for the property's own fields. */
export function mainHouseSummary(
  block: BlockInputPayload,
): { beds: number; baths: number; area: number } | null {
  const floor = block.floors[0];
  if (!floor) return null;
  const details = floorUnitDetails(block, floor, 0);
  if (!details.layout) return null;
  return {
    beds: details.beds,
    baths: details.baths,
    area: details.area,
  };
}

const startGroup = (units: number): LevelGroup => ({ use: "residential", units, layout: null });

/**
 * Where Bulk generate starts for this type (same presets as "Add block"; the
 * owner changes any of it): floor letters for flats, single rooms, bedsitters
 * or hostel beds on the home floors, shops or offices, shops below homes for
 * mixed use, furnished homes for serviced apartments, and a row of houses in
 * the type's style for houses and estates.
 */
export function bulkStartSpec(preset: TypePreset | null, name: string): BuildingSpec {
  const base: BuildingSpec = {
    name,
    numbering: preset?.numbering ?? "letters",
    prefix: "",
    basements: 0,
    basement: { use: "parking", units: 0 },
    ground: startGroup(2),
    mezzanine: null,
    upperFloors: 4,
    upper: startGroup(4),
    lowerUpper: null,
    top: null,
    duplex: false,
    upperFloorMode: "keep",
  };
  if (!preset) return base;
  if (preset.setup === "house" || preset.setup === "estate") {
    const style = preset.houseStyle ?? "bungalow";
    return {
      ...base,
      kind: "houses",
      houses: {
        count: 6,
        style,
        storeys: HOUSE_STYLE_STOREYS[style],
        layout: "3br",
        area: null,
        rent: null,
        dsq: "none",
      },
    };
  }
  const homes = (group: LevelGroup): LevelGroup => ({
    ...group,
    layout: preset.floor?.unitLayout ?? null,
    ...(preset.floor?.bedsPerRoom ? { bedsPerRoom: preset.floor.bedsPerRoom } : {}),
    ...(preset.furnished ? { details: { features: ["furnished"] } } : {}),
  });
  if (preset.mixed) {
    return {
      ...base,
      ground: { use: "commercial", units: 2 },
      upper: homes(base.upper),
    };
  }
  if (preset.purpose !== "residential") {
    return {
      ...base,
      ground: { use: preset.purpose, units: 2 },
      upper: { use: preset.purpose, units: 4 },
    };
  }
  return { ...base, ground: homes(base.ground as LevelGroup), upper: homes(base.upper) };
}
