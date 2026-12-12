import type { BlockInputPayload, FloorInputPayload } from "@/hooks/use-properties";
import {
  cleanFeatures,
  type DsqMode,
  type FloorSpecial,
  HOUSE_STYLE_LABELS,
  type HouseStyle,
  isKitchenType,
  type KitchenType,
  MAX_BEDS_PER_ROOM,
  MAX_ENSUITES,
  MEZZANINE_LEVEL,
  type NumberingStyle,
  UNIT_LAYOUT_LABELS,
  UNIT_PREFIX_PATTERN,
  type UnitFeature,
  type UnitLayout,
} from "@/lib/building";
import { holdsUnits, type PropertyPurpose, PURPOSE_LABELS } from "@/lib/domain-enums";
import { normalizeUpperFloorMode, type UpperFloorMode } from "@/lib/duplex-layout";
import { defaultFloorName, MIN_FLOOR_LEVEL } from "@/lib/floor-names";
import { countPreviewUnits, previewBlock } from "@/lib/structure-preview";

/**
 * The bulk generator's building description (decisions 2026-12-01), the way
 * an architect states it: basements, ground floor, mezzanine, upper floors and
 * a top level, e.g. "B2 + G + M + 5 + PH". Each group has its use, units per
 * level, unit type (homes) and size; shops or offices may take the lower upper
 * floors. Produces one block for the structure editor, where any floor or unit
 * can still be changed.
 */
/**
 * What every home in a group has (client decisions 2026-12-12): common
 * bathrooms and en-suite bedrooms (blank = the type's own), kitchen and
 * features. Saved as the same plan for each home, changeable per home later.
 */
export interface HomeDetails {
  baths?: number | null;
  ensuites?: number | null;
  kitchen?: KitchenType | null;
  /** Unset = the type's own (a single room shares its bathroom and toilet). */
  features?: UnitFeature[] | null;
}

export interface LevelGroup {
  use: PropertyPurpose;
  /** Units on each level of the group (ignored for parking). */
  units: number;
  /** Homes only: bedsitter … 4 bedroom. */
  layout?: UnitLayout | null;
  /** Size of each unit, m². */
  area?: number | null;
  /** Monthly rent of each unit (blank = the property's rent). */
  rent?: number | null;
  /** Homes only: servant quarters with each home, or let separately. */
  dsq?: DsqMode | null;
  /** Homes only: hostel rooms of this many beds, each bed let on its own (1 = not a hostel). */
  bedsPerRoom?: number | null;
  /** Homes only (not hostels): each home's bathrooms, kitchen and features. */
  details?: HomeDetails | null;
}

/** An estate or compound of houses (one unit each). */
export interface HousesSpec {
  count: number;
  style: HouseStyle;
  storeys: number;
  layout?: UnitLayout | null;
  area?: number | null;
  rent?: number | null;
  dsq?: DsqMode | null;
  /** Each house's bathrooms, kitchen and features. */
  details?: HomeDetails | null;
}

export interface BuildingSpec {
  name: string;
  /** A building of floors (default) or a group of houses. */
  kind?: "building" | "houses";
  houses?: HousesSpec | null;
  numbering: NumberingStyle;
  prefix: string;
  basements: number;
  basement: LevelGroup;
  /** null = the building has no ground floor (e.g. stilts). */
  ground: LevelGroup | null;
  mezzanine: LevelGroup | null;
  upperFloors: number;
  upper: LevelGroup;
  /** Shops or offices on Floor 1 up to `upTo` (the rest of the upper floors stay `upper`). */
  lowerUpper: (LevelGroup & { upTo: number }) | null;
  /** An extra top level above the upper floors. */
  top: { kind: FloorSpecial; group: LevelGroup } | null;
  /** Homes on the upper floors span two floors (or three with `span: 3`). */
  duplex: boolean;
  span?: 2 | 3;
  upperFloorMode?: UpperFloorMode | null;
}

const isHouses = (spec: BuildingSpec) => spec.kind === "houses" && spec.houses != null;

const MAX_BASEMENTS = Math.abs(MIN_FLOOR_LEVEL);

/** "B2 + G + M + 5 + PH": how the building is described on drawings and approvals. */
export function buildingCode(spec: BuildingSpec): string {
  if (isHouses(spec) && spec.houses) {
    const n = spec.houses.count;
    return `${n} ${HOUSE_STYLE_LABELS[spec.houses.style].toLowerCase()}${n === 1 ? "" : "s"}`;
  }
  const parts: string[] = [];
  if (spec.basements > 0) parts.push(`B${spec.basements}`);
  if (spec.ground) parts.push("G");
  if (spec.mezzanine) parts.push("M");
  if (spec.upperFloors > 0) parts.push(String(spec.upperFloors));
  if (spec.top) parts.push(spec.top.kind === "penthouse" ? "PH" : "R");
  return parts.join(" + ") || "—";
}

const planCount = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(MAX_ENSUITES, Math.floor(value)))
    : null;

/**
 * One plan per home when the group sets any detail, so every home starts the
 * same; none otherwise (the homes take their type's defaults, as before).
 */
export function detailPlans(
  details: HomeDetails | null | undefined,
  count: number,
): FloorInputPayload["unitPlans"] {
  if (!details || count <= 0) return undefined;
  const plan = {
    ...(planCount(details.baths) != null ? { baths: planCount(details.baths) } : {}),
    ...(planCount(details.ensuites) != null ? { ensuites: planCount(details.ensuites) } : {}),
    ...(isKitchenType(details.kitchen) ? { kitchen: details.kitchen } : {}),
    ...(details.features != null ? { features: cleanFeatures(details.features) } : {}),
  };
  if (Object.keys(plan).length === 0) return undefined;
  return Array.from({ length: Math.min(count, 200) }, () => ({
    ...plan,
    ...(plan.features ? { features: [...plan.features] } : {}),
  }));
}

function floorFrom(
  level: number,
  group: LevelGroup,
  special: FloorSpecial | null = null,
): FloorInputPayload {
  const parking = !holdsUnits(group.use);
  const homes = !parking && group.use === "residential";
  const beds = homes ? Math.max(1, Math.floor(group.bedsPerRoom ?? 1)) : 1;
  const units = parking ? 0 : Math.max(0, Math.floor(group.units));
  const plans = homes && beds === 1 ? detailPlans(group.details, units) : undefined;
  return {
    level,
    label: "",
    unitsPerFloor: units,
    bedsPerRoom: beds,
    dsq: homes && beds === 1 ? (group.dsq ?? "none") : "none",
    unitNames: [],
    rentOverride: parking ? null : (group.rent ?? null),
    purpose: group.use,
    duplex: false,
    special,
    unitLayout: !homes || beds > 1 ? null : (group.layout ?? null),
    unitArea: parking ? null : (group.area ?? null),
    ...(plans ? { unitPlans: plans } : {}),
  };
}

/** Problems with the description itself (before the structure rules run). */
export function buildingSpecProblems(spec: BuildingSpec): string[] {
  const problems: string[] = [];
  if (!spec.name.trim()) problems.push("Give the block a name.");
  if (!UNIT_PREFIX_PATTERN.test(spec.prefix)) {
    problems.push("A prefix is up to 6 letters, digits or dashes.");
  }
  const whole = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
  if (isHouses(spec) && spec.houses) {
    if (!whole(spec.houses.count, 500) || spec.houses.count < 1) {
      problems.push("Houses: 1 to 500.");
    }
    if (!whole(spec.houses.storeys, 3) || spec.houses.storeys < 1) {
      problems.push("Storeys: 1 to 3.");
    }
    return problems;
  }
  if (!whole(spec.basements, MAX_BASEMENTS)) problems.push(`Basements: 0 to ${MAX_BASEMENTS}.`);
  if (!whole(spec.upperFloors, 199)) problems.push("Upper floors: 0 to 199.");
  for (const [group, what] of [
    [spec.basement, "basement"],
    [spec.ground, "ground floor"],
    [spec.mezzanine, "mezzanine"],
    [spec.upper, "upper floor"],
    [spec.lowerUpper, "shop/office floor"],
    [spec.top?.group ?? null, "top level"],
  ] as const) {
    if (group && !whole(group.units, 200)) problems.push(`Units per ${what}: 0 to 200.`);
    const beds = group?.bedsPerRoom ?? 1;
    if (group && (!whole(beds, MAX_BEDS_PER_ROOM) || beds < 1)) {
      problems.push(`Beds per hostel room: 1 to ${MAX_BEDS_PER_ROOM}.`);
    } else if (group && beds > 1 && group.units % beds !== 0) {
      problems.push(
        `Bed spaces per ${what} must be a multiple of ${beds} (rooms of ${beds} beds).`,
      );
    }
  }
  if (spec.mezzanine && !spec.ground) problems.push("A mezzanine needs a ground floor below it.");
  if (spec.top && spec.top.kind === "penthouse" && !holdsUnits(spec.top.group.use)) {
    problems.push("A penthouse holds units; choose its use.");
  }
  if (spec.lowerUpper && !whole(spec.lowerUpper.upTo, Math.max(0, spec.upperFloors))) {
    problems.push("Shops/offices can go up to the highest upper floor.");
  }
  const levels =
    spec.basements +
    (spec.ground ? 1 : 0) +
    (spec.mezzanine ? 1 : 0) +
    spec.upperFloors +
    (spec.top ? 1 : 0);
  if (levels === 0) problems.push("Add at least one level.");
  return problems;
}

/** The floors, lowest first (the next one is the floor above). */
export function buildingFloors(spec: BuildingSpec): FloorInputPayload[] {
  const floors: FloorInputPayload[] = [];
  for (let b = spec.basements; b >= 1; b--) floors.push(floorFrom(-b, spec.basement));
  if (spec.ground) floors.push(floorFrom(0, spec.ground));
  if (spec.mezzanine) floors.push(floorFrom(MEZZANINE_LEVEL, spec.mezzanine));
  for (let level = 1; level <= spec.upperFloors; level++) {
    const lower = spec.lowerUpper && level <= spec.lowerUpper.upTo ? spec.lowerUpper : null;
    floors.push(floorFrom(level, lower ?? spec.upper));
  }
  if (spec.top) floors.push(floorFrom(spec.upperFloors + 1, spec.top.group, spec.top.kind));

  // Duplex homes: an upper home floor spanning into the home floor above it
  // (never from or into shops, offices, parking, hostel rooms, the mezzanine or
  // the top level). Triplexes take three home floors at a time.
  if (spec.duplex) {
    const mode = normalizeUpperFloorMode(spec.upperFloorMode);
    const homes = (f: FloorInputPayload | undefined) =>
      f != null &&
      f.level >= 1 &&
      !f.special &&
      f.purpose === "residential" &&
      f.unitsPerFloor > 0 &&
      (f.bedsPerRoom ?? 1) <= 1;
    if (spec.span === 3) {
      let i = 0;
      while (i < floors.length) {
        if (homes(floors[i]) && homes(floors[i + 1]) && homes(floors[i + 2])) {
          floors[i].duplex = true;
          floors[i].spanLevels = 3;
          floors[i].upperFloorMode = mode;
          i += 3;
        } else i += 1;
      }
    } else {
      floors.forEach((floor, i) => {
        if (homes(floor) && homes(floors[i + 1])) {
          floor.duplex = true;
          floor.upperFloorMode = mode;
        }
      });
    }
  }
  return floors;
}

export function buildingBlock(spec: BuildingSpec): BlockInputPayload {
  if (isHouses(spec) && spec.houses) {
    const h = spec.houses;
    const housePlans = detailPlans(h.details, Math.max(0, Math.floor(h.count)));
    return {
      name: spec.name.trim(),
      rentOverride: null,
      purpose: "residential",
      duplex: false,
      kind: "houses",
      numbering: "letters",
      unitPrefix: spec.prefix,
      floors: [
        {
          level: 0,
          label: "",
          unitsPerFloor: Math.max(0, Math.floor(h.count)),
          unitNames: [],
          rentOverride: h.rent ?? null,
          purpose: "residential",
          duplex: false,
          special: null,
          unitLayout: h.layout ?? null,
          unitArea: h.area ?? null,
          bedsPerRoom: 1,
          dsq: h.dsq ?? "none",
          houseStyle: h.style,
          houseStoreys: h.storeys,
          ...(housePlans ? { unitPlans: housePlans } : {}),
        },
      ],
    };
  }
  return {
    name: spec.name.trim(),
    rentOverride: null,
    purpose: null,
    duplex: false,
    numbering: spec.numbering,
    unitPrefix: spec.prefix,
    floors: buildingFloors(spec),
  };
}

/** One line per run of identical levels, top first, and the unit count. */
export function describeBuilding(spec: BuildingSpec): {
  code: string;
  lines: { range: string; detail: string; names: string }[];
  units: number;
  error: string | null;
} {
  const block = buildingBlock(spec);
  const preview = previewBlock(block);
  const lines: { range: string; detail: string; names: string }[] = [];
  if (block.kind === "houses" && spec.houses) {
    const h = spec.houses;
    const names = preview.floors[0]?.names ?? [];
    lines.push({
      range: "Houses",
      detail: [
        HOUSE_STYLE_LABELS[h.style],
        `${h.storeys} storey${h.storeys === 1 ? "" : "s"}`,
        h.layout ? UNIT_LAYOUT_LABELS[h.layout] : null,
        h.dsq === "included" ? "with DSQ" : h.dsq === "separate" ? "DSQ let separately" : null,
      ]
        .filter(Boolean)
        .join(" · "),
      names: names.slice(0, 3).join(", "),
    });
    return {
      code: buildingCode(spec),
      lines,
      units: countPreviewUnits(block),
      error: preview.error,
    };
  }
  const floors = block.floors;
  let i = 0;
  while (i < floors.length) {
    const first = floors[i];
    const count = preview.floors[i]?.layout.count ?? 0;
    let j = i;
    const same = (f: FloorInputPayload, k: number) =>
      f.purpose === first.purpose &&
      f.unitLayout === first.unitLayout &&
      (f.bedsPerRoom ?? 1) === (first.bedsPerRoom ?? 1) &&
      (f.dsq ?? "none") === (first.dsq ?? "none") &&
      !f.special &&
      !first.special &&
      f.level !== MEZZANINE_LEVEL &&
      first.level !== MEZZANINE_LEVEL &&
      Math.sign(f.level) === Math.sign(first.level) &&
      (preview.floors[k]?.layout.count ?? 0) === count;
    while (j + 1 < floors.length && same(floors[j + 1], j + 1)) j++;
    const last = floors[j];
    const name = (f: FloorInputPayload) => defaultFloorName(f.level, f.special);
    const use = (first.purpose ?? "residential") as PropertyPurpose;
    const beds = first.bedsPerRoom ?? 1;
    const kind =
      use !== "residential"
        ? null
        : beds > 1
          ? `hostel, ${beds} beds per room`
          : first.unitLayout
            ? UNIT_LAYOUT_LABELS[first.unitLayout]
            : null;
    const dsqCount = preview.floors[i]?.dsqNames.length ?? 0;
    const extra = first.dsq === "included" ? "with DSQ" : dsqCount > 0 ? `+ ${dsqCount} DSQ` : null;
    const perLevel = beds > 1 ? `${count} beds per level` : `${count} per level`;
    lines.push({
      range: i === j ? name(first) : `${name(first)} – ${name(last)}`,
      detail: holdsUnits(use)
        ? [PURPOSE_LABELS[use], perLevel, kind, extra].filter(Boolean).join(" · ")
        : PURPOSE_LABELS[use],
      names: (preview.floors[i]?.names ?? []).slice(0, 3).join(", "),
    });
    i = j + 1;
  }
  return {
    code: buildingCode(spec),
    lines: lines.reverse(),
    units: countPreviewUnits(block),
    error: preview.error,
  };
}
