import { FLOOR_SPECIAL_LABELS, UNIT_LAYOUT_DEFAULTS } from "@/lib/building";
import type { PropertyPurpose } from "@/lib/domain-enums";
import {
  buildLayoutUnitNames,
  type LayoutFloorSpec,
  resolveBlockLayout,
} from "@/lib/duplex-layout";
import { floorNaming, floorUnitDetails, topSpanIndex, wantsSeparateDsq } from "@/lib/floor-units";
import type { BlockInput, PersistedBlock, UnitInsert } from "@/lib/schemas/structure";
import { MAX_UNITS_PER_PROPERTY } from "@/lib/schemas/structure";
import { assertUniqueUnitNames, dsqUnitName, letterLabel } from "@/lib/unit-naming";

function layoutFloorsFor(
  block: PersistedBlock | undefined,
  spec: BlockInput,
  propertyPurpose: PropertyPurpose | null = null,
): LayoutFloorSpec[] {
  return spec.floors.map((floorSpec, floorIndex) => {
    const persisted = block?.floors[floorIndex];
    return {
      use: floorSpec.purpose ?? spec.purpose ?? propertyPurpose ?? null,
      level: floorSpec.level,
      unitsPerFloor: floorSpec.unitsPerFloor ?? persisted?.unitsPerFloor ?? 0,
      duplex: floorSpec.duplex != null ? floorSpec.duplex : (persisted?.duplex ?? null),
      unitDuplex: floorSpec.unitDuplex ?? persisted?.unitDuplex ?? [],
      upperFloorMode: floorSpec.upperFloorMode ?? persisted?.upperFloorMode ?? null,
      spanLevels: floorSpec.spanLevels ?? persisted?.spanLevels ?? 2,
    };
  });
}

/**
 * Build the `Unit` documents for a newly created property. `persisted` is the
 * property's saved `blocks` array (subdoc ids), `specs` is the validated create
 * payload; they are zipped by index.
 *
 * Duplex vs simplex is resolved per unit (unit -> floor -> block) and the floors
 * above a duplex/triplex follow the floor's `upperFloorMode` — see
 * lib/duplex-layout.ts. Names, types, DSQs, hostel beds and houses come from
 * lib/floor-units, shared with the structure editor and its preview.
 */
export function buildUnitInserts(
  propertyId: string,
  ownerId: string,
  persisted: PersistedBlock[],
  specs: BlockInput[],
  propertyPurpose: PropertyPurpose | null = null,
): UnitInsert[] {
  const inserts: UnitInsert[] = [];

  persisted.forEach((block, blockIndex) => {
    const spec = specs[blockIndex];
    if (!spec) return;

    const blockDuplex = spec.duplex ?? block.duplex ?? false;
    // A floor marked duplex with no floor above is refused, never quietly single.
    const layouts = resolveBlockLayout(layoutFloorsFor(block, spec, propertyPurpose), blockDuplex, {
      blockName: spec.name,
      strictFloorDuplex: true,
    });
    const blockSource = {
      numbering: spec.numbering ?? block.numbering,
      unitPrefix: spec.unitPrefix ?? block.unitPrefix,
      kind: spec.kind ?? block.kind,
    };

    const blockNames: string[] = [];
    block.floors.forEach((floor, floorIndex) => {
      const layout = layouts[floorIndex];
      if (!layout) return;
      const floorSpec = spec.floors[floorIndex];
      const source = { ...floor, ...floorSpec };
      const topIndex = topSpanIndex(floorIndex, layout.span, block.floors.length);
      const topFloor = topIndex == null ? null : block.floors[topIndex];
      const topSpec = topIndex == null ? null : spec.floors[topIndex];
      const names = buildLayoutUnitNames(
        floor.level,
        topFloor?.level ?? null,
        layout.duplexFlags,
        floorSpec?.unitNames,
        floorNaming(blockSource, source),
        topFloor
          ? {
              special: topSpec?.special ?? topFloor.special ?? null,
              code: topSpec?.unitCode ?? topFloor.unitCode ?? null,
            }
          : null,
      );
      const special = source.special ?? null;
      const floorLabel =
        (floor.label ?? "").trim() ||
        (blockSource.kind === "houses" ? "Houses" : special ? FLOOR_SPECIAL_LABELS[special] : "");
      // Floors above the unit's own that a duplex (1) or triplex (2) reaches.
      const spanned =
        topIndex == null
          ? []
          : block.floors.slice(floorIndex + 1, topIndex + 1).map((fl) => String(fl._id));
      blockNames.push(...names);

      names.forEach((name, unitIndex) => {
        const multi = layout.duplexFlags[unitIndex] === true && spanned.length > 0;
        const letter = letterLabel(unitIndex);
        inserts.push({
          propertyId,
          ownerId,
          blockId: String(block._id),
          blockName: block.name,
          floorId: String(floor._id),
          floorLevel: floor.level,
          floorLabel,
          name,
          letter,
          status: "available",
          rent: null,
          purpose: null,
          ...floorUnitDetails(blockSource, source, unitIndex),
          spanFloors: multi ? spanned.length + 1 : 1,
          secondaryFloorId: multi ? spanned[0] : "",
          secondaryFloorLevel: multi ? (block.floors[floorIndex + 1]?.level ?? 0) : 0,
          spanFloorIds: multi ? spanned : [],
          tenantId: [],
        });
        // A servant quarter let on its own, next to its home.
        if (wantsSeparateDsq(blockSource, source)) {
          const dsqName = dsqUnitName(name);
          blockNames.push(dsqName);
          inserts.push({
            propertyId,
            ownerId,
            blockId: String(block._id),
            blockName: block.name,
            floorId: String(floor._id),
            floorLevel: floor.level,
            floorLabel,
            name: dsqName,
            letter: `${letter}-DSQ`,
            status: "available",
            rent: null,
            purpose: "residential",
            layout: "dsq",
            beds: UNIT_LAYOUT_DEFAULTS.dsq.beds,
            baths: UNIT_LAYOUT_DEFAULTS.dsq.baths,
            area: 0,
            hasDsq: false,
            dsqOf: letter,
            houseStyle: null,
            storeys: null,
            spanFloors: 1,
            secondaryFloorId: "",
            secondaryFloorLevel: 0,
            spanFloorIds: [],
            tenantId: [],
          });
        }
      });
    });
    // Unit names are unique per block.
    assertUniqueUnitNames(blockNames);
  });

  if (inserts.length > MAX_UNITS_PER_PROPERTY) {
    throw new Error(`A property may have at most ${MAX_UNITS_PER_PROPERTY} units`);
  }
  return inserts;
}

/**
 * Validate every block's duplex layout before anything is written. Returns the
 * first human-readable error, or null when the layout is valid.
 */
export function validateBlockLayouts(
  specs: BlockInput[],
  propertyPurpose: PropertyPurpose | null = null,
): string | null {
  for (const block of specs) {
    try {
      resolveBlockLayout(
        layoutFloorsFor(undefined, block, propertyPurpose),
        block.duplex ?? false,
        {
          blockName: block.name,
          strictFloorDuplex: true,
        },
      );
    } catch (error) {
      return error instanceof Error ? error.message : "Invalid duplex layout";
    }
  }
  return null;
}

/**
 * Total units the create payload would generate (used for pre-insert
 * validation). Duplexes that take slots on the floor above are accounted for;
 * an invalid layout falls back to the raw entered counts so the caller's cap
 * check stays conservative and the layout error surfaces at generation time.
 */
export function countRequestedUnits(specs: BlockInput[]): number {
  return specs.reduce((total, block) => {
    try {
      const layouts = resolveBlockLayout(layoutFloorsFor(undefined, block), block.duplex ?? false);
      return total + layouts.reduce((sum, layout) => sum + layout.count, 0);
    } catch {
      return total + block.floors.reduce((sum, floor) => sum + (floor.unitsPerFloor ?? 0), 0);
    }
  }, 0);
}
