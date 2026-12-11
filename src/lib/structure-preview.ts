import type { BlockInputPayload } from "@/hooks/use-properties";
import type { PropertyPurpose } from "@/lib/domain-enums";
import { buildLayoutUnitNames, type FloorLayout, resolveBlockLayout } from "@/lib/duplex-layout";
import { floorNaming, topSpanIndex, wantsSeparateDsq } from "@/lib/floor-units";
import { dsqUnitName } from "@/lib/unit-naming";

/**
 * Client-side mirror of the server's structure resolution, for editors and
 * previews. It resolves through the same `resolveBlockLayout` and the same
 * naming (lib/floor-units) the create and reconcile flows use, so what the UI
 * shows (and blocks) is exactly what the server would accept and materialise.
 */

export interface PreviewFloor {
  layout: FloorLayout;
  /** Unit names in position order, duplexes as `3A-4A`, triplexes as `3A-5A`. */
  names: string[];
  /** Servant quarters let separately, one per home (`1A-DSQ`). */
  dsqNames: string[];
}

export interface PreviewBlock {
  floors: PreviewFloor[];
  /** First layout error for this block (the server would reject the save), or null. */
  error: string | null;
}

export function previewBlock(
  block: BlockInputPayload,
  propertyPurpose: PropertyPurpose | null = null,
): PreviewBlock {
  const errors: string[] = [];
  // Errors are collected rather than thrown so the editor keeps every duplex
  // control visible while the user fixes the problem.
  const floors = block.floors.map((floor) => ({
    ...floor,
    use: floor.purpose ?? block.purpose ?? propertyPurpose,
  }));
  const layouts = resolveBlockLayout(floors, block.duplex ?? false, {
    blockName: block.name,
    strictFloorDuplex: true,
    collectErrors: errors,
  });
  return {
    error: errors[0] ?? null,
    floors: layouts.map((layout, index) => {
      const floor = block.floors[index];
      const top = topSpanIndex(index, layout.span, block.floors.length);
      const names = buildLayoutUnitNames(
        floor.level,
        top == null ? null : block.floors[top].level,
        layout.duplexFlags,
        floor.unitNames,
        floorNaming(block, floor),
        top == null
          ? null
          : { special: block.floors[top].special ?? null, code: block.floors[top].unitCode },
      );
      return {
        layout,
        names,
        dsqNames: wantsSeparateDsq(block, floor) ? names.map(dsqUnitName) : [],
      };
    }),
  };
}

/** Units a payload block materialises (after duplexes take slots above), DSQs included. */
export function countPreviewUnits(
  block: BlockInputPayload,
  propertyPurpose: PropertyPurpose | null = null,
): number {
  return previewBlock(block, propertyPurpose).floors.reduce(
    (sum, floor) => sum + floor.layout.count + floor.dsqNames.length,
    0,
  );
}
