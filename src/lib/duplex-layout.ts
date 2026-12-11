import { defaultFloorName } from "@/lib/floor-names";
import {
  duplexUnitName,
  type NamingOptions,
  type NextFloorNaming,
  unitName,
} from "@/lib/unit-naming";

/**
 * Duplex / simplex layout resolution.
 *
 * A unit is a duplex (spans its floor and the floor directly above it in the
 * same block) or a simplex (single floor). The flag resolves from most to least
 * specific:
 *
 *   unit override (`unitDuplex[i]`) -> floor flag (`duplex`) -> block flag
 *
 * so one property can mix duplex and simplex at every level: whole blocks,
 * individual floors, or individual units on the same floor.
 *
 * The block flag only fills in where a duplex fits (client sketch review,
 * 2026-12-11): never on a floor that duplexes from below already reach (so a
 * whole-block duplex gives 1A-2A, 3A-4A, never 1A-2A and 2A-3A), never into a
 * floor of another use (a shop never runs up into homes), and never across a
 * missing floor. A floor's or unit's own choice is checked instead
 * (`structureProblems`).
 *
 * What a duplex does to the floor above is chosen on the floor the duplexes
 * start from (`upperFloorMode`):
 *
 * - `keep`    — the floor above keeps its own unit count (default; the
 *               behaviour before this setting existed).
 * - `consume` — the floor above's `unitsPerFloor` is its number of slots; every
 *               duplex spanning into it takes one slot.
 * - `full`    — the floor above holds no standalone units.
 *
 * This module is pure: the create flow, the structure reconcile and the editor
 * preview all resolve layouts through it, so they can never disagree.
 */

export const UPPER_FLOOR_MODES = ["keep", "consume", "full"] as const;
export type UpperFloorMode = (typeof UPPER_FLOOR_MODES)[number];
export const DEFAULT_UPPER_FLOOR_MODE: UpperFloorMode = "keep";

export const UPPER_FLOOR_MODE_LABELS: Record<UpperFloorMode, string> = {
  keep: "Floors above keep their own units",
  consume: "Each one takes a unit slot above",
  full: "Floors above fully taken",
};

export interface LayoutFloorSpec {
  level: number;
  unitsPerFloor?: number | null;
  /** Floor-level duplex flag; null/undefined inherits the block flag. */
  duplex?: boolean | null;
  /** Per-unit overrides by position; null/undefined inherits the floor flag. */
  unitDuplex?: (boolean | null | undefined)[] | null;
  /** How duplexes starting on this floor affect the floor above. */
  upperFloorMode?: UpperFloorMode | null;
  /** Floors each multi-level unit on this floor spans: 2 (duplex, default) or 3 (triplex). */
  spanLevels?: number | null;
  /** The floor's use (its own, else its block's); a block duplex never crosses uses. */
  use?: string | null;
}

/** A whole floor is missing between two levels (half levels are optional). */
export function levelGap(lower: number, upper: number): boolean {
  return Math.floor(lower) + 1 < upper;
}

export interface FloorLayout {
  level: number;
  /** The `unitsPerFloor` value entered for this floor. */
  requested: number;
  /** Units actually materialised on this floor after duplexes from below. */
  count: number;
  /** One entry per materialised unit: true = duplex. */
  duplexFlags: boolean[];
  duplexCount: number;
  upperFloorMode: UpperFloorMode;
  /** Units the floor below took from this floor (`consume` / `full`). */
  takenByBelow: number;
  /** Whether this floor has enough floors above it for its duplexes (or triplexes). */
  hasFloorAbove: boolean;
  /** Floors each multi-level unit here spans (2 duplex, 3 triplex). */
  span: number;
}

/** 2 for duplex, 3 for triplex. */
export function normalizeSpan(value: unknown): 2 | 3 {
  return value === 3 ? 3 : 2;
}

export class DuplexLayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DuplexLayoutError";
  }
}

export function normalizeUpperFloorMode(value: unknown): UpperFloorMode {
  return (UPPER_FLOOR_MODES as readonly unknown[]).includes(value)
    ? (value as UpperFloorMode)
    : DEFAULT_UPPER_FLOOR_MODE;
}

function floorName(level: number): string {
  return defaultFloorName(level);
}

export interface ResolveBlockLayoutOptions {
  blockName?: string;
  /**
   * When true, a floor whose own `duplex` flag is explicitly `true` but has no
   * floor above is an error. A duplex inherited from the block on the top floor
   * is always resolved to simplex silently (there is nothing to span into).
   */
  strictFloorDuplex?: boolean;
  /**
   * When provided, layout errors are pushed here instead of thrown and the
   * layout is still resolved (clamped), so an editor can keep showing every
   * control the user needs to fix the problem.
   */
  collectErrors?: string[];
}

/**
 * Resolve every floor of one block, in array order (index + 1 is the floor
 * above, matching how duplex units pick their secondary floor). A floor's
 * multi-level units span `spanLevels` floors (2 duplex, 3 triplex); floors
 * they reach lose slots as their `upperFloorMode` says.
 */
export function resolveBlockLayout(
  floors: LayoutFloorSpec[],
  blockDuplex: boolean | null | undefined,
  options: ResolveBlockLayoutOptions = {},
): FloorLayout[] {
  const where = options.blockName ? ` in block "${options.blockName}"` : "";
  const layouts: FloorLayout[] = [];
  const fail = (message: string) => {
    if (options.collectErrors) options.collectErrors.push(message);
    else throw new DuplexLayoutError(message);
  };

  floors.forEach((floor, index) => {
    const requested = Math.max(0, Math.floor(Number(floor.unitsPerFloor ?? 0) || 0));
    const span = normalizeSpan(floor.spanLevels);

    // Duplexes (1 floor up) and triplexes (2 floors up) from the floors below
    // that reach this floor take its slots, as their floor's mode says.
    let count = requested;
    let takenByBelow = 0;
    for (let b = 0; b < index; b++) {
      const below = layouts[b];
      if (below.duplexCount === 0 || b + below.span - 1 < index) continue;
      if (below.upperFloorMode === "consume") {
        if (below.duplexCount > count) {
          fail(
            `${floorName(floor.level)}${where} has ${count} unit slot(s) but ${below.duplexCount} ${below.span === 3 ? "triplex" : "duplex"} unit(s) from ${floorName(below.level).toLowerCase()} reach into it. Increase its slots or reduce the units below.`,
          );
        }
        takenByBelow += Math.min(count, below.duplexCount);
        count = Math.max(0, count - below.duplexCount);
      } else if (below.upperFloorMode === "full") {
        takenByBelow += count;
        count = 0;
      }
    }

    const hasFloorAbove = index + span - 1 < floors.length;
    if (options.strictFloorDuplex && floor.duplex === true && !hasFloorAbove) {
      fail(
        `${defaultFloorName(floor.level)}${where} is marked duplex but has no floor above to span into.`,
      );
    }
    // The block flag fills in only where a duplex fits (see the header).
    const reachedFromBelow = layouts.some(
      (below, b) => below.duplexCount > 0 && b + below.span - 1 >= index,
    );
    const reached = floors.slice(index + 1, index + span);
    let prev = floor;
    const fits =
      hasFloorAbove &&
      !reachedFromBelow &&
      reached.every((above) => {
        const ok =
          (above.use ?? null) === (floor.use ?? null) && !levelGap(prev.level, above.level);
        prev = above;
        return ok;
      });
    const floorDefault = floor.duplex ?? (fits ? (blockDuplex ?? false) : false);

    const duplexFlags = Array.from({ length: count }, (_, unitIndex) => {
      const override = floor.unitDuplex?.[unitIndex];
      if (override === true && !hasFloorAbove) {
        fail(
          `Unit ${unitIndex + 1} on ${floorName(floor.level).toLowerCase()}${where} is marked duplex but there is no floor above to span into.`,
        );
      }
      const wanted = override ?? floorDefault;
      return wanted === true && hasFloorAbove;
    });

    layouts.push({
      level: floor.level,
      requested,
      count,
      duplexFlags,
      duplexCount: duplexFlags.filter(Boolean).length,
      upperFloorMode: normalizeUpperFloorMode(floor.upperFloorMode),
      takenByBelow,
      hasFloorAbove,
      span,
    });
  });

  return layouts;
}

/**
 * Unit names for one resolved floor. A custom name at a position wins;
 * otherwise duplexes get `3A-4A` and simplex units get `3A`.
 */
export function buildLayoutUnitNames(
  level: number,
  nextLevel: number | null,
  duplexFlags: boolean[],
  customNames?: string[],
  naming: NamingOptions = {},
  next: NextFloorNaming | null = null,
): string[] {
  return duplexFlags.map((isDuplex, index) => {
    const custom = customNames?.[index]?.trim();
    if (custom && custom.length > 0) return custom;
    return isDuplex && nextLevel != null
      ? duplexUnitName(level, nextLevel, index, naming, next)
      : unitName(level, index, naming);
  });
}

/**
 * Trim a per-unit override list to the floor's unit count. Explicit choices
 * are kept as-is (never collapsed into "inherit"), so a later change to the
 * floor or block flag cannot silently flip units someone set by hand.
 */
export function normalizeUnitDuplex(
  unitDuplex: (boolean | null | undefined)[] | null | undefined,
  count: number,
): (boolean | null)[] {
  if (!unitDuplex || unitDuplex.length === 0) return [];
  const trimmed = unitDuplex
    .slice(0, count)
    .map((value) => (value === true || value === false ? value : null));
  while (trimmed.length > 0 && trimmed[trimmed.length - 1] === null) trimmed.pop();
  return trimmed;
}
