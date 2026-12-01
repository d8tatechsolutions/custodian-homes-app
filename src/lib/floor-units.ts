import {
  type BlockKind,
  type DsqMode,
  type FloorSpecial,
  HOUSE_STYLE_STOREYS,
  type HouseStyle,
  isUnitLayout,
  type NumberingStyle,
  UNIT_LAYOUT_DEFAULTS,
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

export interface FloorUnitSource {
  special?: FloorSpecial | null;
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
}

/** A new unit's type, beds, baths, size, DSQ and (houses) style and storeys. */
export function floorUnitDetails(block: BlockNamingSource, floor: FloorUnitSource): UnitDetails {
  const hostel = block.kind !== "houses" && (floor.bedsPerRoom ?? 1) > 1;
  const layout: UnitLayout | null = hostel
    ? "bedspace"
    : isUnitLayout(floor.unitLayout)
      ? floor.unitLayout
      : null;
  const defaults = layout ? UNIT_LAYOUT_DEFAULTS[layout] : { beds: 0, baths: 0 };
  const houses = block.kind === "houses";
  const style = houses ? (floor.houseStyle ?? null) : null;
  return {
    layout,
    beds: defaults.beds,
    baths: defaults.baths,
    area: typeof floor.unitArea === "number" && floor.unitArea > 0 ? floor.unitArea : 0,
    hasDsq: !hostel && floor.dsq === "included",
    houseStyle: style,
    storeys: houses ? (floor.houseStoreys ?? (style ? HOUSE_STYLE_STOREYS[style] : 1)) : null,
  };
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
