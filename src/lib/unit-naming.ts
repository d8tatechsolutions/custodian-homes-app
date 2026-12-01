/**
 * Unit naming helpers.
 *
 * Units are named by floor followed by a letter: `3A`, `3B` on floor 3, `GA`
 * on the ground floor and `B1A` in basement 1 (`lib/floor-names`). Callers may
 * override the generated names with custom ones (the in-charge can rename a unit).
 */

import type { FloorSpecial, NumberingStyle } from "@/lib/building";
import { floorShortName } from "@/lib/floor-names";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Zero-based letter label: 0 -> "A", 25 -> "Z", 26 -> "AA", 27 -> "AB", ...
 */
export function letterLabel(index: number): string {
  if (!Number.isFinite(index) || index < 0) {
    throw new Error("letterLabel expects a non-negative integer");
  }
  let n = Math.floor(index);
  let out = "";
  do {
    out = LETTERS[n % 26] + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/** "G" for the ground floor, "B1"/"B2" for basements, the number above ground. */
export function floorPrefix(level: number): string {
  return floorShortName(level);
}

/**
 * How a block numbers its units (decision 2026-12-01): letters (1A, GA, B1A)
 * or door numbers (101, G01, B101), optionally after a prefix ("A-1A").
 * `special` is the floor's Penthouse/Rooftop mark (PH…, R…).
 */
export interface NamingOptions {
  style?: NumberingStyle | null;
  prefix?: string | null;
  special?: FloorSpecial | null;
  /** Houses blocks: "House 1", "House 2" (the prefix replaces "House "). */
  houses?: boolean;
  /** Hostel rooms: each room's beds are units "1A-1", "1A-2"… */
  bedsPerRoom?: number | null;
}

/** Position on a floor in the chosen style: "A"/"B" or "01"/"02". */
function positionCode(index: number, style: NumberingStyle): string {
  return style === "numbers" ? String(index + 1).padStart(2, "0") : letterLabel(index);
}

/** One unit's name: `3A` / `301`, `GA` / `G01`, `B1A` / `B101`, with the block's prefix. */
export function unitName(level: number, index: number, naming: NamingOptions = {}): string {
  if (naming.houses) return `${naming.prefix?.length ? naming.prefix : "House "}${index + 1}`;
  const style = naming.style ?? "letters";
  const beds = Math.max(1, Math.floor(naming.bedsPerRoom ?? 1));
  const room = beds > 1 ? Math.floor(index / beds) : index;
  const base = `${naming.prefix ?? ""}${floorShortName(level, naming.special)}${positionCode(room, style)}`;
  return beds > 1 ? `${base}-${(index % beds) + 1}` : base;
}

/** A servant quarter let on its own: "3A-DSQ". */
export function dsqUnitName(homeName: string): string {
  return `${homeName}-DSQ`;
}

/** A duplex spanning two floors: `3A-4A` / `301-401` (the prefix is written once). */
export function duplexUnitName(
  level: number,
  nextLevel: number,
  index: number,
  naming: NamingOptions = {},
  nextSpecial: FloorSpecial | null = null,
): string {
  const style = naming.style ?? "letters";
  return `${unitName(level, index, naming)}-${floorShortName(nextLevel, nextSpecial)}${positionCode(index, style)}`;
}

/** Default unit name for a floor level and zero-based index: `3A`, `GA`, ... */
export function defaultUnitName(level: number, index: number): string {
  return `${floorPrefix(level)}${letterLabel(index)}`;
}

/** Default duplex unit name spanning two floors: `3A-4A`, `GA-1A`, ... */
export function defaultDuplexUnitName(level: number, nextLevel: number, index: number): string {
  return `${floorPrefix(level)}${letterLabel(index)}-${floorPrefix(nextLevel)}${letterLabel(index)}`;
}

/**
 * Build `count` unit names for a floor. `customNames` (if provided) override the
 * generated name at the matching index; blank custom entries fall back to the
 * default.
 */
export function buildUnitNames(level: number, count: number, customNames?: string[]): string[] {
  const total = Math.max(0, Math.floor(count));
  return Array.from({ length: total }, (_, i) => {
    const custom = customNames?.[i]?.trim();
    return custom && custom.length > 0 ? custom : defaultUnitName(level, i);
  });
}

/**
 * Build `count` duplex unit names spanning `level` and `nextLevel`.
 * `customNames` (if provided) override the generated name at the matching index.
 */
export function buildDuplexUnitNames(
  level: number,
  nextLevel: number,
  count: number,
  customNames?: string[],
): string[] {
  const total = Math.max(0, Math.floor(count));
  return Array.from({ length: total }, (_, i) => {
    const custom = customNames?.[i]?.trim();
    return custom && custom.length > 0 ? custom : defaultDuplexUnitName(level, nextLevel, i);
  });
}

/**
 * Ensure unit names within a single block are unique. Throws on the first
 * duplicate so callers can surface a validation error.
 */
export function assertUniqueUnitNames(names: string[]): void {
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.trim().toLowerCase();
    if (seen.has(key)) {
      throw new Error(`Duplicate unit name in block: ${name}`);
    }
    seen.add(key);
  }
}
