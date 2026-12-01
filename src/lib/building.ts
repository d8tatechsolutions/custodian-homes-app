import { plainText, type Translate } from "@/lib/i18n/plain";

/**
 * Building vocabulary (decisions 2026-12-01), shared by the editor, the bulk
 * generator, the server and every screen that names a floor or a unit.
 *
 * Levels: Basement 5…1 (-5…-1), Ground floor (0), Mezzanine (0.5, between the
 * ground floor and Floor 1), Floor 1…n, and optionally a Penthouse or Rooftop
 * as the top level of a block.
 *
 * Unit numbering, chosen per block:
 *   letters  B1A · GA · MA · 1A · 12C · PHA · RA
 *   numbers  B101 · G01 · M01 · 101 · 1203 · PH01 · R01   (door numbers)
 * with an optional prefix ("A-" → A-1A, A-101). Any unit can be renamed.
 */

export const MEZZANINE_LEVEL = 0.5;

export const FLOOR_SPECIALS = ["penthouse", "rooftop"] as const;
export type FloorSpecial = (typeof FLOOR_SPECIALS)[number];
export const FLOOR_SPECIAL_LABELS: Record<FloorSpecial, string> = {
  penthouse: "Penthouse",
  rooftop: "Rooftop",
};

export const NUMBERING_STYLES = ["letters", "numbers"] as const;
export type NumberingStyle = (typeof NUMBERING_STYLES)[number];
export const NUMBERING_LABELS: Record<NumberingStyle, string> = {
  letters: "Letters (1A, 1B, GA)",
  numbers: "Door numbers (101, 102, G01)",
};
/** A prefix: up to 6 letters, digits or dashes. */
export const UNIT_PREFIX_PATTERN = /^[A-Za-z0-9-]{0,6}$/;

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
/** Beds and baths a new unit of each layout starts with (editable per unit). */
export const UNIT_LAYOUT_DEFAULTS: Record<UnitLayout, { beds: number; baths: number }> = {
  // Single room: shared bathroom.
  single: { beds: 0, baths: 0 },
  bedsitter: { beds: 0, baths: 1 },
  studio: { beds: 0, baths: 1 },
  "1br": { beds: 1, baths: 1 },
  "2br": { beds: 2, baths: 2 },
  "3br": { beds: 3, baths: 2 },
  "4br": { beds: 4, baths: 3 },
  "5br": { beds: 5, baths: 4 },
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

/** Levels a floor may have: whole numbers from -5 to 200, or the mezzanine. */
export function isValidLevel(level: number): boolean {
  return (
    Number.isFinite(level) &&
    level >= -5 &&
    level <= 200 &&
    (Number.isInteger(level) || level === MEZZANINE_LEVEL)
  );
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

export const HOUSE_STYLES = ["bungalow", "maisonette", "townhouse", "villa"] as const;
export type HouseStyle = (typeof HOUSE_STYLES)[number];
export const HOUSE_STYLE_LABELS: Record<HouseStyle, string> = {
  bungalow: "Bungalow",
  maisonette: "Maisonette",
  townhouse: "Townhouse",
  villa: "Villa",
};
/** Storeys each style usually has (the owner can change it, 1–3). */
export const HOUSE_STYLE_STOREYS: Record<HouseStyle, number> = {
  bungalow: 1,
  maisonette: 2,
  townhouse: 3,
  villa: 2,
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
