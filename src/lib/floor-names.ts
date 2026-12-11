import {
  FLOOR_SPECIAL_LABELS,
  type FloorSpecial,
  LOWER_GROUND_LEVEL,
  MEZZANINE_LEVEL,
  UPPER_GROUND_LEVEL,
} from "@/lib/building";
import { plainText, type Translate } from "@/lib/i18n/plain";

/**
 * Floor names (decision 2026-12-01): the ground floor is level 0, levels below
 * it are basements, levels above it are numbered floors, 0.5 is the mezzanine,
 * and a block's top level may be its Penthouse or Rooftop.
 *
 *   level  2    → "Floor 2"        short "2"   units 2A, 2B… (or 201, 202…)
 *   level 0.5   → "Mezzanine"      short "M"   units MA… (or M01…)
 *   level 0.25  → "Upper ground"   short "UG"  units UGA… (or UG01…)
 *   level  0    → "Ground floor"   short "G"   units GA… (or G01…)
 *   level -0.5  → "Lower ground"   short "LG"  units LGA… (or LG01…)
 *   level -1    → "Basement 1"     short "B1"  units B1A… (or B101…)
 *
 * A floor's own label (set by the owner) always wins. Use these everywhere a
 * floor is named, so no screen calls a basement "Floor -1".
 */
export const MIN_FLOOR_LEVEL = -5;
export const MAX_FLOOR_LEVEL = 200;

export function defaultFloorName(
  level: number,
  special?: FloorSpecial | null,
  t: Translate = plainText,
): string {
  if (special) return t(FLOOR_SPECIAL_LABELS[special]);
  if (level === MEZZANINE_LEVEL) return t("Mezzanine");
  if (level === UPPER_GROUND_LEVEL) return t("Upper ground");
  if (level === LOWER_GROUND_LEVEL) return t("Lower ground");
  if (level === 0) return t("Ground floor");
  if (level < 0) return t("Basement {n}", { n: Math.abs(Math.trunc(level)) });
  return t("Floor {n}", { n: Math.trunc(level) });
}

/** The owner's label, or the default name. */
export function floorName(
  level: number,
  label?: string | null,
  special?: FloorSpecial | null,
  t: Translate = plainText,
): string {
  const own = label?.trim();
  // Owner labels pass through too: known words ("Houses") translate, the rest stay as written.
  return own ? t(own) : defaultFloorName(level, special, t);
}

/** Short form for tight spaces and unit names: "B1", "LG", "G", "UG", "M", "3", "PH", "R". */
export function floorShortName(level: number, special?: FloorSpecial | null): string {
  if (special === "penthouse") return "PH";
  if (special === "rooftop") return "R";
  if (level === MEZZANINE_LEVEL) return "M";
  if (level === UPPER_GROUND_LEVEL) return "UG";
  if (level === LOWER_GROUND_LEVEL) return "LG";
  if (level === 0) return "G";
  if (level < 0) return `B${Math.abs(Math.trunc(level))}`;
  return String(Math.trunc(level));
}

/** Floors listed top to bottom, as you see a building (highest first). */
export function compareFloorsTopDown(a: { level: number }, b: { level: number }): number {
  return b.level - a.level;
}

/** "Block A" for a block named "A" or "Block A" (never "Block Block A"). */
export function blockLabel(name: string | null | undefined): string {
  const own = (name ?? "").trim();
  if (!own) return "";
  return /^block\b/i.test(own) ? own : `Block ${own}`;
}
