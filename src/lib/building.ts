import { plainText, type Translate } from "@/lib/i18n/plain";

/**
 * Building vocabulary (decisions 2026-12-01), shared by the editor, the bulk
 * generator, the server and every screen that names a floor or a unit.
 *
 * Levels: Basement 5…1 (-5…-1), Lower ground (-0.5, between Basement 1 and the
 * ground floor), Ground floor (0), Upper ground (0.25) and Mezzanine (0.5), both
 * between the ground floor and Floor 1, Floor 1…n, and optionally a Penthouse or
 * Rooftop as the top level of a block (client sketch, 2026-12-11).
 *
 * Unit numbering, chosen per block:
 *   letters        B1A · LGA · GA · UGA · MA · 1A · 12C · PHA · RA
 *   numbers        B101 · LG01 · G01 · UG01 · M01 · 101 · 1203 · PH01 · R01
 *   floor-letters  B1-1 · LG1 · GF1 · UG1 · MZ1 · A1 (Floor 1) · B1 (Floor 2) · PH1
 * with an optional prefix ("A-" → A-1A, A-101). A floor may have its own code
 * ("S" → S1, S2 for shops) and any unit can be renamed.
 */

export const MEZZANINE_LEVEL = 0.5;
export const UPPER_GROUND_LEVEL = 0.25;
export const LOWER_GROUND_LEVEL = -0.5;
/** Levels between whole floors, lowest first. */
export const HALF_LEVELS = [LOWER_GROUND_LEVEL, UPPER_GROUND_LEVEL, MEZZANINE_LEVEL] as const;

export const FLOOR_SPECIALS = ["penthouse", "rooftop"] as const;
export type FloorSpecial = (typeof FLOOR_SPECIALS)[number];
export const FLOOR_SPECIAL_LABELS: Record<FloorSpecial, string> = {
  penthouse: "Penthouse",
  rooftop: "Rooftop",
};

export const NUMBERING_STYLES = ["letters", "numbers", "floor-letters"] as const;
export type NumberingStyle = (typeof NUMBERING_STYLES)[number];
export const NUMBERING_LABELS: Record<NumberingStyle, string> = {
  letters: "Letters (1A, 1B, GA)",
  numbers: "Door numbers (101, 102, G01)",
  "floor-letters": "Floor letter + number (A1, A2, then B1)",
};
/** A prefix: up to 6 letters, digits or dashes. */
export const UNIT_PREFIX_PATTERN = /^[A-Za-z0-9-]{0,6}$/;
/** A floor's own code in unit names ("S" → S1, SA, S01): up to 6 letters, digits or dashes. */
export const FLOOR_CODE_PATTERN = /^[A-Za-z0-9-]{0,6}$/;

/** What a home has (client sketch 2026-12-11: "with balcony" / "no balcony"). */
export const UNIT_FEATURES = [
  "balcony",
  "terrace",
  "garden",
  "parking",
  "furnished",
  "bathtub",
  "shared_bathroom",
  "shared_toilet",
] as const;
export type UnitFeature = (typeof UNIT_FEATURES)[number];
export const UNIT_FEATURE_LABELS: Record<UnitFeature, string> = {
  balcony: "Balcony",
  terrace: "Terrace",
  garden: "Garden",
  parking: "Parking space",
  furnished: "Furnished",
  bathtub: "Bathtub",
  shared_bathroom: "Shared bathroom",
  shared_toilet: "Shared toilet",
};
/** What a new single room starts with (client 2026-12-12); per home, can be unticked. */
export const SHARED_ROOM_FEATURES = ["shared_bathroom", "shared_toilet"] as const;
/** A home's features with the single-room shared ticks added (each once, list order). */
export function withSharedRoom(features: readonly unknown[] | null | undefined): UnitFeature[] {
  return cleanFeatures([...(features ?? []), ...SHARED_ROOM_FEATURES]);
}
export function isUnitFeature(value: unknown): value is UnitFeature {
  return typeof value === "string" && (UNIT_FEATURES as readonly string[]).includes(value);
}
/** Known features only, each once, in the list's order. */
export function cleanFeatures(values: readonly unknown[] | null | undefined): UnitFeature[] {
  const set = new Set((values ?? []).filter(isUnitFeature));
  return UNIT_FEATURES.filter((f) => set.has(f));
}
/** Open-plan or separate kitchen (client request 2026-12-12); null = not said. */
export const KITCHEN_TYPES = ["open", "closed"] as const;
export type KitchenType = (typeof KITCHEN_TYPES)[number];
export const KITCHEN_LABELS: Record<KitchenType, string> = {
  open: "Open kitchen",
  closed: "Closed kitchen",
};
export function isKitchenType(value: unknown): value is KitchenType {
  return typeof value === "string" && (KITCHEN_TYPES as readonly string[]).includes(value);
}

/**
 * Bedrooms with a bathroom inside (client 2026-12-12). A home's `baths` is the
 * total: its common bathrooms plus these. One is the master en-suite.
 */
export const MAX_ENSUITES = 20;
export function ensuiteCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.min(MAX_ENSUITES, Math.floor(value))
    : 0;
}
/** "Master en-suite", "2 en-suite bedrooms", or null when there are none. */
export function ensuiteLabel(ensuites: unknown, t: Translate = plainText): string | null {
  const count = ensuiteCount(ensuites);
  if (count === 0) return null;
  return count === 1 ? t("Master en-suite") : t("{count} en-suite bedrooms", { count });
}
/** Common bathrooms: the total less the en-suites (never below 0). */
export function commonBaths(unit: { baths?: number | null; ensuites?: number | null }): number {
  return Math.max(0, (unit.baths ?? 0) - ensuiteCount(unit.ensuites));
}

/** A home's kitchen, en-suites and features in words: ["Open kitchen", "Master en-suite", "Balcony"]. */
export function unitDetailLabels(
  unit: { kitchen?: string | null; features?: readonly string[] | null; ensuites?: number | null },
  t: Translate = plainText,
): string[] {
  const out: string[] = [];
  if (isKitchenType(unit.kitchen)) out.push(t(KITCHEN_LABELS[unit.kitchen]));
  const ensuites = ensuiteLabel(unit.ensuites, t);
  if (ensuites) out.push(ensuites);
  for (const feature of cleanFeatures(unit.features)) out.push(t(UNIT_FEATURE_LABELS[feature]));
  return out;
}

/** Photos a single home may have. */
export const MAX_UNIT_PHOTOS = 8;

/** What a home is; shops, offices and store rooms have no layout, only a size. */
export const UNIT_LAYOUTS = [
  "single",
  "bedsitter",
  "studio",
  "1br",
  "2br",
  "3br",
  "4br",
  "5br",
  "bedspace",
  "dsq",
] as const;
export type UnitLayout = (typeof UNIT_LAYOUTS)[number];
export const UNIT_LAYOUT_LABELS: Record<UnitLayout, string> = {
  single: "Single room",
  bedsitter: "Bedsitter",
  studio: "Studio",
  "1br": "1 bedroom",
  "2br": "2 bedroom",
  "3br": "3 bedroom",
  "4br": "4 bedroom",
  "5br": "5+ bedroom",
  bedspace: "Hostel bed",
  dsq: "Servant quarter (DSQ)",
};
/**
 * Beds and common baths a new unit of each layout starts with (editable per
 * unit). Every home from 1 bedroom up starts with 1 bathroom and no en-suite;
 * the owner adds en-suites (client 2026-12-12: not every home is self-contained).
 */
export const UNIT_LAYOUT_DEFAULTS: Record<UnitLayout, { beds: number; baths: number }> = {
  // Single room: shared bathroom.
  single: { beds: 0, baths: 0 },
  bedsitter: { beds: 0, baths: 1 },
  studio: { beds: 0, baths: 1 },
  "1br": { beds: 1, baths: 1 },
  "2br": { beds: 2, baths: 1 },
  "3br": { beds: 3, baths: 1 },
  "4br": { beds: 4, baths: 1 },
  "5br": { beds: 5, baths: 1 },
  bedspace: { beds: 1, baths: 0 },
  dsq: { beds: 1, baths: 1 },
};

/** Layouts an owner picks for a floor of homes (hostel beds and DSQs are set by their own options). */
export const HOME_LAYOUTS = UNIT_LAYOUTS.filter(
  (l): l is Exclude<UnitLayout, "bedspace" | "dsq"> => l !== "bedspace" && l !== "dsq",
);

export function isUnitLayout(value: unknown): value is UnitLayout {
  return typeof value === "string" && (UNIT_LAYOUTS as readonly string[]).includes(value);
}

/** Levels a floor may have: whole numbers from -5 to 200, lower ground, upper ground or the mezzanine. */
export function isValidLevel(level: number): boolean {
  return (
    Number.isFinite(level) &&
    level >= -5 &&
    level <= 200 &&
    (Number.isInteger(level) || (HALF_LEVELS as readonly number[]).includes(level))
  );
}

/** Lower ground, upper ground and mezzanine: levels between whole floors. */
export function isHalfLevel(level: number): boolean {
  return (HALF_LEVELS as readonly number[]).includes(level);
}

/** A new unit's type, beds, baths and size, from its floor's settings. */
export function unitStartDetails(floor: {
  unitLayout?: UnitLayout | null;
  unitArea?: number | null;
}): { layout: UnitLayout | null; beds: number; baths: number; area: number } {
  const layout = isUnitLayout(floor.unitLayout) ? floor.unitLayout : null;
  const defaults = layout ? UNIT_LAYOUT_DEFAULTS[layout] : { beds: 0, baths: 0 };
  return {
    layout,
    beds: defaults.beds,
    baths: defaults.baths,
    area: typeof floor.unitArea === "number" && floor.unitArea > 0 ? floor.unitArea : 0,
  };
}

/** Servant quarters per floor of homes (decision 2026-12-01: the owner chooses). */
export const DSQ_MODES = ["none", "included", "separate"] as const;
export type DsqMode = (typeof DSQ_MODES)[number];
export const DSQ_MODE_LABELS: Record<DsqMode, string> = {
  none: "No DSQ",
  included: "DSQ included with each home",
  separate: "DSQ let separately (its own unit)",
};

/** A block is a building (floors) or an estate of houses (each house one unit). */
export const BLOCK_KINDS = ["building", "houses"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const HOUSE_STYLES = ["bungalow", "maisonette", "townhouse", "villa", "mansion"] as const;
export type HouseStyle = (typeof HOUSE_STYLES)[number];
export const HOUSE_STYLE_LABELS: Record<HouseStyle, string> = {
  bungalow: "Bungalow",
  maisonette: "Maisonette",
  townhouse: "Townhouse",
  villa: "Villa",
  mansion: "Mansion",
};
/** Storeys each style usually has (the owner can change it, 1–3). */
export const HOUSE_STYLE_STOREYS: Record<HouseStyle, number> = {
  bungalow: 1,
  maisonette: 2,
  townhouse: 3,
  villa: 2,
  // A mansion starts at 2 storeys (client decision 2026-12-12).
  mansion: 2,
};

/** Hostel rooms: beds per room that are let one by one. */
export const MAX_BEDS_PER_ROOM = 6;

/** What a unit is, in a few words: "Maisonette · 2 storeys · 3 bedroom + DSQ", "Duplex · 2 bedroom". */
export function unitKindLabel(
  unit: {
    layout?: UnitLayout | null;
    hasDsq?: boolean | null;
    houseStyle?: HouseStyle | null;
    storeys?: number | null;
    spanFloors?: number | null;
  },
  t: Translate = plainText,
): string {
  const parts: string[] = [];
  if (unit.houseStyle) {
    parts.push(t(HOUSE_STYLE_LABELS[unit.houseStyle]));
    if ((unit.storeys ?? 1) > 1) parts.push(t("{n} storeys", { n: unit.storeys ?? 1 }));
  }
  if (unit.spanFloors === 3) parts.push(t("Triplex"));
  else if (unit.spanFloors === 2) parts.push(t("Duplex"));
  const layout = unit.layout ? t(UNIT_LAYOUT_LABELS[unit.layout]) : "";
  if (layout) parts.push(unit.hasDsq ? t("{layout} + DSQ", { layout }) : layout);
  else if (unit.hasDsq) parts.push(t("With DSQ"));
  return parts.join(" · ");
}
