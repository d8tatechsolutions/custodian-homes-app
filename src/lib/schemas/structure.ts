import { z } from "zod";
import {
  BLOCK_KINDS,
  type BlockKind,
  DSQ_MODES,
  type DsqMode,
  FLOOR_CODE_PATTERN,
  FLOOR_SPECIALS,
  type FloorSpecial,
  HOUSE_STYLES,
  type HouseStyle,
  isHalfLevel,
  isValidLevel,
  KITCHEN_TYPES,
  MAX_BEDS_PER_ROOM,
  MAX_ENSUITES,
  NUMBERING_STYLES,
  type NumberingStyle,
  UNIT_FEATURES,
  UNIT_LAYOUTS,
  UNIT_PREFIX_PATTERN,
  type UnitLayout,
} from "@/lib/building";
import {
  DEFAULT_PROPERTY_PURPOSE,
  holdsUnits,
  PROPERTY_PURPOSES,
  type PropertyPurpose,
} from "@/lib/domain-enums";
import { levelGap, UPPER_FLOOR_MODES, type UpperFloorMode } from "@/lib/duplex-layout";
import { defaultFloorName, MAX_FLOOR_LEVEL, MIN_FLOOR_LEVEL } from "@/lib/floor-names";

export const floorInput = z.object({
  // Whole floors from Basement 5 to Floor 200, Lower ground (-0.5), Upper
  // ground (0.25) or the Mezzanine (0.5).
  level: z.coerce.number().min(MIN_FLOOR_LEVEL).max(MAX_FLOOR_LEVEL).refine(isValidLevel, {
    message: "A floor is a whole number, lower ground, upper ground or the mezzanine",
  }),
  label: z.string().trim().max(60).optional(),
  rentOverride: z.coerce.number().nonnegative().nullable().optional(),
  purpose: z.enum(PROPERTY_PURPOSES).nullable().optional(),
  unitsPerFloor: z.coerce.number().int().min(0).max(200).default(0),
  // Optional custom unit names for this floor (overrides generated GA/GB/3A).
  unitNames: z.array(z.string().trim().min(1).max(24)).optional(),
  // The floor's own code in unit names ("S" → S1, SA, S01); empty = the floor's.
  unitCode: z
    .string()
    .trim()
    .regex(FLOOR_CODE_PATTERN, "A floor code is up to 6 letters, digits or dashes")
    .optional(),
  // Each home's type and features by position (client sketch 2026-12-11).
  unitPlans: z
    .array(
      z
        .object({
          layout: z.enum(UNIT_LAYOUTS).nullable().optional(),
          features: z.array(z.enum(UNIT_FEATURES)).max(UNIT_FEATURES.length).optional(),
          kitchen: z.enum(KITCHEN_TYPES).nullable().optional(),
          // Common bathrooms and en-suite bedrooms (client 2026-12-12).
          baths: z.coerce.number().int().min(0).max(MAX_ENSUITES).nullable().optional(),
          ensuites: z.coerce.number().int().min(0).max(MAX_ENSUITES).nullable().optional(),
        })
        .nullable(),
    )
    .max(200)
    .optional(),
  // Duplex override: null/undefined inherits from the block-level setting.
  duplex: z.boolean().nullable().optional(),
  // Per-unit duplex overrides by position on this floor (null = inherit the
  // floor flag). Lets one floor mix duplex and simplex units.
  unitDuplex: z.array(z.boolean().nullable()).max(200).optional(),
  // How duplexes that start on this floor affect the floor above.
  upperFloorMode: z.enum(UPPER_FLOOR_MODES).nullable().optional(),
  /** The block's top level as Penthouse or Rooftop. */
  special: z.enum(FLOOR_SPECIALS).nullable().optional(),
  /** What new units on this floor are, and their size (m²). */
  unitLayout: z.enum(UNIT_LAYOUTS).nullable().optional(),
  unitArea: z.coerce.number().min(0).max(100_000).nullable().optional(),
  /** Duplexes span 2 floors; triplexes 3. */
  spanLevels: z
    .union([z.literal(2), z.literal(3)])
    .nullable()
    .optional(),
  /** Hostel rooms: beds per room, each let as its own unit (1 = not a hostel). */
  bedsPerRoom: z.coerce.number().int().min(1).max(MAX_BEDS_PER_ROOM).nullable().optional(),
  dsq: z.enum(DSQ_MODES).nullable().optional(),
  houseStyle: z.enum(HOUSE_STYLES).nullable().optional(),
  houseStoreys: z.coerce.number().int().min(1).max(3).nullable().optional(),
});

export const blockInput = z.object({
  name: z.string().trim().min(1).max(80),
  rentOverride: z.coerce.number().nonnegative().nullable().optional(),
  purpose: z.enum(PROPERTY_PURPOSES).nullable().optional(),
  floors: z.array(floorInput).min(1).max(200),
  // Block-level duplex default: when true, every unit on every floor spans
  // to the floor above. Individual floors can override via floor.duplex.
  duplex: z.boolean().optional(),
  numbering: z.enum(NUMBERING_STYLES).optional(),
  kind: z.enum(BLOCK_KINDS).optional(),
  unitPrefix: z
    .string()
    .trim()
    .regex(UNIT_PREFIX_PATTERN, "A prefix is up to 6 letters, digits or dashes")
    .optional(),
});

/**
 * Rules across a block's floors (decision 2026-12-01): one floor per level, and
 * a parking floor (its own use, or its block's) holds no units and no duplexes.
 */
export function structureProblems(
  blocks: {
    name: string;
    purpose?: PropertyPurpose | null;
    duplex?: boolean;
    kind?: BlockKind | null;
    floors: {
      level: number;
      purpose?: PropertyPurpose | null;
      unitsPerFloor?: number;
      unitNames?: string[];
      duplex?: boolean | null;
      unitDuplex?: (boolean | null | undefined)[] | null;
      special?: FloorSpecial | null;
      spanLevels?: number | null;
      bedsPerRoom?: number | null;
    }[];
  }[],
  /** The property's use, when known: floors and blocks without their own use take it. */
  propertyPurpose?: PropertyPurpose | null,
): string[] {
  const problems: string[] = [];
  for (const block of blocks) {
    // An estate of houses: one row of houses on the ground, nothing else.
    if (block.kind === "houses") {
      const ground = block.floors.filter((floor) => floor.level === 0);
      if (block.floors.length !== 1 || ground.length !== 1) {
        problems.push(`${block.name} is a group of houses, so it has one row at ground level.`);
      }
      for (const floor of block.floors) {
        if ((floor.duplex ?? block.duplex ?? false) === true) {
          problems.push(
            `${block.name}: houses set their storeys instead of duplexes. Turn duplex off.`,
          );
        }
        if ((floor.bedsPerRoom ?? 1) > 1) {
          problems.push(`${block.name}: houses can't be hostel rooms.`);
        }
        if (!holdsUnits(floor.purpose ?? block.purpose ?? null)) {
          problems.push(`${block.name}: houses can't be parking.`);
        }
      }
      continue;
    }
    const seen = new Set<number>();
    for (const floor of block.floors) {
      const name = `${block.name}, ${defaultFloorName(floor.level)}`;
      if (seen.has(floor.level)) problems.push(`${name} is listed twice.`);
      seen.add(floor.level);
      const use = floor.purpose ?? block.purpose ?? null;
      if (!holdsUnits(use)) {
        if ((floor.unitsPerFloor ?? 0) > 0 || (floor.unitNames?.length ?? 0) > 0) {
          problems.push(`${name} is parking, so it has no units. Set its units to 0.`);
        }
        if (floor.duplex === true) problems.push(`${name} is parking and can't hold duplexes.`);
      }
      // Hostel floors: rooms of N beds, each bed let on its own.
      const beds = floor.bedsPerRoom ?? 1;
      if (beds > 1) {
        const slots = floor.unitsPerFloor ?? 0;
        if (slots % beds !== 0) {
          problems.push(
            `${name} has rooms of ${beds} beds, so its bed spaces must be a multiple of ${beds}.`,
          );
        }
        if ((floor.duplex ?? block.duplex ?? false) === true) {
          problems.push(`${name} is hostel rooms and can't hold duplexes.`);
        }
      }
    }
    // A duplex spans into the floor above: that floor can't be parking.
    const byLevel = [...block.floors].sort((a, b) => a.level - b.level);
    // Penthouse / Rooftop: only the block's top level, and only one.
    const top = byLevel[byLevel.length - 1];
    for (const floor of byLevel) {
      if (floor.special && floor !== top) {
        problems.push(
          `${block.name}: only the top level can be the ${floor.special === "penthouse" ? "Penthouse" : "Rooftop"}.`,
        );
      }
    }
    // The block's own duplex switch only fills in where a duplex fits
    // (lib/duplex-layout); a floor's or unit's own choice is checked here.
    byLevel.forEach((floor, i) => {
      const duplex = floor.duplex === true || (floor.unitDuplex ?? []).some((v) => v === true);
      const ownUse = floor.purpose ?? block.purpose ?? null;
      if (!duplex || !holdsUnits(ownUse)) return;
      // A duplex reaches 1 floor up, a triplex 2: none of them can be parking.
      const kind = floor.spanLevels === 3 ? "triplexes" : "duplexes";
      const where = `${block.name}: ${kind} on ${defaultFloorName(floor.level)}`;
      const reached = byLevel.slice(i + 1, i + (floor.spanLevels === 3 ? 3 : 2));
      if (reached.some((above) => !holdsUnits(above.purpose ?? block.purpose ?? null))) {
        problems.push(
          `${where} can't reach into a parking floor above. Turn duplex off for that floor.`,
        );
      } else if (
        reached.some((above) => {
          // Unknown uses (no property use given) are not compared.
          const a = ownUse ?? propertyPurpose ?? null;
          const b = above.purpose ?? block.purpose ?? propertyPurpose ?? null;
          return a != null && b != null && a !== b;
        })
      ) {
        // Shops never run up into homes (client sketch review, 2026-12-11).
        problems.push(
          `${where} can't reach into a floor with another use. Turn duplex off or give both floors the same use.`,
        );
      }
      let below = floor.level;
      for (const above of reached) {
        if (levelGap(below, above.level)) {
          problems.push(
            `${where} can't skip a missing floor. Add the floor between, or turn duplex off.`,
          );
          break;
        }
        below = above.level;
      }
    });
  }
  return problems;
}

/**
 * Things worth a second look that are still allowed (client sketch review,
 * 2026-12-11): a missing floor (some buildings skip one, such as Floor 13), and
 * lower ground, upper ground or a mezzanine with no ground floor.
 */
export function structureWarnings(
  blocks: { name: string; kind?: BlockKind | null; floors: { level: number }[] }[],
): string[] {
  const warnings: string[] = [];
  for (const block of blocks) {
    if (block.kind === "houses") continue;
    const levels = [...new Set(block.floors.map((floor) => floor.level))].sort((a, b) => a - b);
    for (let i = 1; i < levels.length; i += 1) {
      if (!levelGap(levels[i - 1], levels[i])) continue;
      const missing: string[] = [];
      for (let level = Math.floor(levels[i - 1]) + 1; level < levels[i]; level += 1) {
        missing.push(defaultFloorName(level));
      }
      warnings.push(
        `${block.name}: ${missing.join(", ")} is missing. Add it, or leave it out on purpose.`,
      );
    }
    const half = levels.filter(isHalfLevel);
    if (half.length > 0 && !levels.includes(0)) {
      warnings.push(
        `${block.name}: ${half.map((level) => defaultFloorName(level)).join(", ")} without a ground floor. Add the ground floor.`,
      );
    }
  }
  return warnings;
}

function checkStructure(blocks: Parameters<typeof structureProblems>[0], ctx: z.RefinementCtx) {
  for (const message of structureProblems(blocks)) ctx.addIssue({ code: "custom", message });
}

/**
 * Floors are stored lowest first: the next floor in the list is the floor above
 * (duplexes span into it), so a basement added last must still come first.
 */
export function sortFloorsByLevel<B extends { floors: { level: number }[] }>(blocks: B[]): B[] {
  return blocks.map((block) => ({
    ...block,
    floors: [...block.floors].sort((a, b) => a.level - b.level),
  }));
}

export const propertyBlocksInput = z
  .array(blockInput)
  .max(50)
  .superRefine(checkStructure)
  .transform(sortFloorsByLevel);

/**
 * Structure-update payload. Identical in shape to the create payload, except
 * each block/floor may carry the `id` of an existing subdocument. The server
 * matches by id to reconcile units (add / rename / remove) instead of treating
 * an edit as a full replace — which would orphan units referenced by move
 * requests and invoices.
 */
export const structureFloorInput = floorInput.extend({
  id: z.string().trim().min(1).optional(),
});

export const structureBlockInput = blockInput.extend({
  id: z.string().trim().min(1).optional(),
  floors: z.array(structureFloorInput).min(1).max(200),
});

export const structureUpdateInput = z.object({
  blocks: z
    .array(structureBlockInput)
    .max(50)
    .superRefine(checkStructure)
    .transform(sortFloorsByLevel),
});

export type FloorInput = z.infer<typeof floorInput>;
export type BlockInput = z.infer<typeof blockInput>;
export type StructureFloorInput = z.infer<typeof structureFloorInput>;
export type StructureBlockInput = z.infer<typeof structureBlockInput>;

/**
 * Flatten a persisted property's blocks + the create specs into the unit
 * documents that should be inserted. Blocks/floors are zipped by index (the
 * persisted subdocuments preserve input order and carry the generated ids).
 */
export interface PersistedFloor {
  _id: unknown;
  level: number;
  label?: string;
  unitsPerFloor?: number;
  rentOverride?: number | null;
  purpose?: PropertyPurpose | null;
  duplex?: boolean | null;
  unitDuplex?: (boolean | null)[];
  upperFloorMode?: UpperFloorMode | null;
  special?: FloorSpecial | null;
  unitLayout?: UnitLayout | null;
  unitArea?: number | null;
  spanLevels?: number | null;
  bedsPerRoom?: number | null;
  dsq?: DsqMode | null;
  houseStyle?: HouseStyle | null;
  houseStoreys?: number | null;
  unitCode?: string;
  unitPlans?: {
    layout?: UnitLayout | null;
    features?: string[];
    kitchen?: string | null;
    baths?: number | null;
    ensuites?: number | null;
  }[];
}

export interface PersistedBlock {
  _id: unknown;
  name: string;
  rentOverride?: number | null;
  purpose?: PropertyPurpose | null;
  duplex?: boolean;
  numbering?: NumberingStyle;
  kind?: BlockKind;
  unitPrefix?: string;
  floors: PersistedFloor[];
}

export interface UnitInsert {
  propertyId: string;
  ownerId: string;
  blockId: string;
  blockName: string;
  floorId: string;
  floorLevel: number;
  floorLabel: string;
  name: string;
  letter: string;
  status: "available";
  rent: number | null;
  purpose?: PropertyPurpose | null;
  /** Bedsitter … 4 bedroom, from the floor (homes only). */
  layout?: UnitLayout | null;
  beds?: number;
  baths?: number;
  area?: number;
  hasDsq?: boolean;
  dsqOf?: string;
  houseStyle?: HouseStyle | null;
  storeys?: number | null;
  /** Balcony, en-suite… (client sketch 2026-12-11). */
  features?: string[];
  kitchen?: string | null;
  /** Bedrooms with their own bathroom (counted in `baths`). */
  ensuites?: number;
  /** Every floor above its own a duplex/triplex reaches. */
  spanFloorIds?: string[];
  /** Number of floors this unit spans (1 = normal, 2 = duplex). */
  spanFloors: number;
  /** ID of the secondary floor (empty if single-floor). */
  secondaryFloorId: string;
  /** Level of the secondary floor (0 if single-floor). */
  secondaryFloorLevel: number;
  /** Array of occupant user ids. Empty = vacant. */
  tenantId: string[];
}

export const MAX_UNITS_PER_PROPERTY = 2000;

/**
 * Effective monthly rent for a unit, resolving the override chain
 * unit -> floor -> block -> rent for its type -> property (rent by type:
 * client sketch review, 2026-12-11). Same order as `resolveUnitRent`.
 */
export function effectiveRent(
  unitRent: number | null | undefined,
  floorRentOverride: number | null | undefined,
  blockRentOverride: number | null | undefined,
  propertyRent: number,
  typeRent?: number | null,
): number {
  return unitRent ?? floorRentOverride ?? blockRentOverride ?? typeRent ?? propertyRent ?? 0;
}

/** A property's rent for one type of home (bedsitter, 2 bedroom…), or null. */
export function layoutRentOf(
  property: { layoutRents?: { layout?: string | null; rent?: number | null }[] | null } | null,
  layout: string | null | undefined,
): number | null {
  if (!property || !layout) return null;
  const row = (property.layoutRents ?? []).find((r) => r.layout === layout);
  return typeof row?.rent === "number" && row.rent >= 0 ? row.rent : null;
}

/** Rent by type as sent by an owner: one row per known type. */
export const layoutRentsInput = z
  .array(
    z.object({
      layout: z.enum(UNIT_LAYOUTS),
      rent: z.coerce.number().nonnegative().max(1_000_000_000),
    }),
  )
  .max(UNIT_LAYOUTS.length)
  .refine((rows) => new Set(rows.map((r) => r.layout)).size === rows.length, {
    message: "Each type of home has one rent",
  });

/**
 * Effective purpose for a unit, resolving the override chain
 * unit -> floor -> block -> property.
 */
export function effectivePurpose(
  unitPurpose?: PropertyPurpose | null,
  floorPurpose?: PropertyPurpose | null,
  blockPurpose?: PropertyPurpose | null,
  propertyPurpose?: PropertyPurpose | null,
): PropertyPurpose {
  return unitPurpose ?? floorPurpose ?? blockPurpose ?? propertyPurpose ?? DEFAULT_PROPERTY_PURPOSE;
}
