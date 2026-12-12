import {
  type BlockKind,
  cleanFeatures,
  type DsqMode,
  type FloorSpecial,
  HOUSE_STYLE_STOREYS,
  type HouseStyle,
  isKitchenType,
  isUnitLayout,
  type KitchenType,
  MAX_ENSUITES,
  type NumberingStyle,
  SHARED_ROOM_FEATURES,
  UNIT_LAYOUT_DEFAULTS,
  type UnitFeature,
  type UnitLayout,
} from "@/lib/building";
import type { NamingOptions } from "@/lib/unit-naming";

/**
 * What every unit on a floor gets, worked out once for the three places that
 * make units (creating a property, editing a structure, the editor preview), so
 * they never disagree.
 */
export interface BlockNamingSource {
  numbering?: NumberingStyle | null;
  unitPrefix?: string | null;
  kind?: BlockKind | null;
}

/**
 * One home on a floor laid out by position (client sketch 2026-12-11: A1 2
 * bedroom, A2 1 bedroom, A3 2 bedroom with balcony…). Empty = the floor's type.
 */
export interface UnitPlan {
  layout?: UnitLayout | null;
  features?: string[] | null;
  kitchen?: string | null;
  /** Common bathrooms (null = the type's default). */
  baths?: number | null;
  /** Bedrooms with a bathroom inside (master en-suite = 1). */
  ensuites?: number | null;
}

/** A plan's bathroom count: a whole number 0–20, or null when not given. */
function planCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(MAX_ENSUITES, Math.floor(value))
    : null;
}

export interface FloorUnitSource {
  special?: FloorSpecial | null;
  /** The floor's own code in unit names ("S" → S1, SA, S01). */
  unitCode?: string | null;
  /** Each home's type and features, by position. */
  unitPlans?: (UnitPlan | null)[] | null;
  unitLayout?: UnitLayout | null;
  unitArea?: number | null;
  bedsPerRoom?: number | null;
  dsq?: DsqMode | null;
  houseStyle?: HouseStyle | null;
  houseStoreys?: number | null;
  purpose?: string | null;
}

export function floorNaming(block: BlockNamingSource, floor: FloorUnitSource): NamingOptions {
  return {
    style: block.numbering ?? "letters",
    prefix: block.unitPrefix ?? "",
    special: floor.special ?? null,
    code: floor.unitCode?.trim() || null,
    houses: block.kind === "houses",
    bedsPerRoom: block.kind === "houses" ? 1 : (floor.bedsPerRoom ?? 1),
  };
}

export interface UnitDetails {
  layout: UnitLayout | null;
  beds: number;
  baths: number;
  area: number;
  hasDsq: boolean;
  houseStyle: HouseStyle | null;
  storeys: number | null;
  features: UnitFeature[];
  kitchen: KitchenType | null;
  /** Bedrooms with their own bathroom; counted in `baths`. */
  ensuites: number;
}

/**
 * A new unit's type, beds, baths, size, features, DSQ and (houses) style and
 * storeys. `position` picks the home's own plan on the floor, if it has one.
 */
export function floorUnitDetails(
  block: BlockNamingSource,
  floor: FloorUnitSource,
  position = -1,
): UnitDetails {
  const hostel = block.kind !== "houses" && (floor.bedsPerRoom ?? 1) > 1;
  const plan = !hostel && position >= 0 ? (floor.unitPlans?.[position] ?? null) : null;
  const layout: UnitLayout | null = hostel
    ? "bedspace"
    : isUnitLayout(plan?.layout)
      ? plan.layout
      : isUnitLayout(floor.unitLayout)
        ? floor.unitLayout
        : null;
  const defaults = layout ? UNIT_LAYOUT_DEFAULTS[layout] : { beds: 0, baths: 0 };
  const houses = block.kind === "houses";
  const style = houses ? (floor.houseStyle ?? null) : null;
  // Common bathrooms plus en-suite bedrooms (never more en-suites than bedrooms).
  const ensuites = Math.min(planCount(plan?.ensuites) ?? 0, defaults.beds);
  return {
    layout,
    beds: defaults.beds,
    baths: (planCount(plan?.baths) ?? defaults.baths) + ensuites,
    area: typeof floor.unitArea === "number" && floor.unitArea > 0 ? floor.unitArea : 0,
    hasDsq: !hostel && floor.dsq === "included",
    houseStyle: style,
    storeys: houses ? (floor.houseStoreys ?? (style ? HOUSE_STYLE_STOREYS[style] : 1)) : null,
    features: startFeatures(layout, plan),
    kitchen: isKitchenType(plan?.kitchen) ? plan.kitchen : null,
    ensuites,
  };
}

/**
 * A home's features. A single room shares the bathroom and toilet (client
 * 2026-12-12) unless its own plan says what it has: picking "Single room" for
 * one home in the editor ticks both there, where the owner can untick them.
 */
function startFeatures(layout: UnitLayout | null, plan: UnitPlan | null): UnitFeature[] {
  const own = cleanFeatures(plan?.features);
  if (layout !== "single" || isUnitLayout(plan?.layout) || own.length > 0) return own;
  return cleanFeatures([...SHARED_ROOM_FEATURES]);
}

/** Plans kept to the floor's count, each with a known type and features only. */
export function normalizeUnitPlans(
  plans: (UnitPlan | null | undefined)[] | null | undefined,
  count: number,
): {
  layout: UnitLayout | null;
  features: UnitFeature[];
  kitchen: KitchenType | null;
  baths: number | null;
  ensuites: number | null;
}[] {
  const out = (plans ?? []).slice(0, Math.max(0, count)).map((plan) => ({
    layout: isUnitLayout(plan?.layout) ? plan.layout : null,
    features: cleanFeatures(plan?.features),
    kitchen: isKitchenType(plan?.kitchen) ? plan.kitchen : null,
    baths: planCount(plan?.baths),
    ensuites: planCount(plan?.ensuites),
  }));
  const empty = (p: (typeof out)[number]) =>
    !p.layout && !p.kitchen && p.features.length === 0 && p.baths == null && p.ensuites == null;
  while (out.length > 0 && empty(out[out.length - 1])) out.pop();
  return out;
}

/** Servant quarters let separately: one per home on the floor. */
export function wantsSeparateDsq(block: BlockNamingSource, floor: FloorUnitSource): boolean {
  return floor.dsq === "separate" && (block.kind === "houses" || (floor.bedsPerRoom ?? 1) <= 1);
}

/** Index of the highest floor a multi-level unit on `index` reaches, or null. */
export function topSpanIndex(index: number, span: number, floorCount: number): number | null {
  const top = index + Math.max(2, span) - 1;
  return top < floorCount ? top : null;
}
