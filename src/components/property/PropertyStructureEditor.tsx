"use client";

import { DoorOpen, Plus, Trash2, Wand2 } from "lucide-react";
import { useState } from "react";
import { T } from "@/components/i18n/T";
import { useScopeCurrency } from "@/components/money/currency-scope";
import { BulkGenerateDialog } from "@/components/property/BulkGenerateDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { BlockInputPayload, FloorInputPayload } from "@/hooks/use-properties";
import {
  BLOCK_KINDS,
  type BlockKind,
  DSQ_MODE_LABELS,
  DSQ_MODES,
  type DsqMode,
  FLOOR_SPECIAL_LABELS,
  FLOOR_SPECIALS,
  type FloorSpecial,
  HOME_LAYOUTS,
  HOUSE_STYLE_LABELS,
  HOUSE_STYLE_STOREYS,
  HOUSE_STYLES,
  type HouseStyle,
  MAX_BEDS_PER_ROOM,
  MEZZANINE_LEVEL,
  NUMBERING_LABELS,
  NUMBERING_STYLES,
  type NumberingStyle,
  UNIT_LAYOUT_LABELS,
  type UnitLayout,
} from "@/lib/building";
import { formatMoney } from "@/lib/currency";
import {
  holdsUnits,
  PROPERTY_PURPOSES,
  type PropertyPurpose,
  PURPOSE_LABELS,
} from "@/lib/domain-enums";
import {
  UPPER_FLOOR_MODE_LABELS,
  UPPER_FLOOR_MODES,
  type UpperFloorMode,
} from "@/lib/duplex-layout";
import { defaultFloorName, floorName, MAX_FLOOR_LEVEL, MIN_FLOOR_LEVEL } from "@/lib/floor-names";

import { useT } from "@/lib/i18n/client";
import { effectiveRent, MAX_UNITS_PER_PROPERTY, structureProblems } from "@/lib/schemas/structure";
import { countPreviewUnits, previewBlock } from "@/lib/structure-preview";

const BLOCK_KIND_LABELS: Record<BlockKind, string> = {
  building: "Building (floors)",
  houses: "Houses (estate or compound)",
};

/** Beds per hostel room: 1 = not a hostel. */
const BED_OPTIONS = Array.from({ length: MAX_BEDS_PER_ROOM }, (_, i) => i + 1);

export interface PropertyStructureEditorProps {
  blocks: BlockInputPayload[];
  onChange: (blocks: BlockInputPayload[]) => void;
  /** Property-level monthly rent, shown as the default when no override is set. */
  baseRent?: number;
  disabled?: boolean;
}

const sortByLevel = (floors: FloorInputPayload[]) => [...floors].sort((a, b) => a.level - b.level);

const emptyFloor = (): FloorInputPayload => ({
  level: 0,
  label: "",
  unitsPerFloor: 0,
  unitNames: [],
});

const emptyBlock = (index: number): BlockInputPayload => ({
  name: `Block ${String.fromCharCode(65 + index)}`,
  rentOverride: null,
  floors: [emptyFloor()],
});

/**
 * Units a block materialises. Duplexes that take slots on the floor above
 * (`consume` / `full`) are accounted for, matching what the server creates.
 */
export function countBlockUnits(block: BlockInputPayload): number {
  // Separate servant quarters are units of their own.
  return countPreviewUnits(block);
}

export function totalUnits(blocks: BlockInputPayload[]): number {
  return blocks.reduce((sum, b) => sum + countBlockUnits(b), 0);
}

export interface StructureSummary {
  blocks: number;
  floors: number;
  units: number;
  /** Total monthly rent across every unit, using floor > block > property rent. */
  monthlyRent: number;
  /** Lowest effective unit rent (0 when there are no units). */
  minRent: number;
  /** Highest effective unit rent (0 when there are no units). */
  maxRent: number;
}

/**
 * At-a-glance totals for a block/floor structure: how many blocks, floors and
 * units it produces, and the resulting monthly rent roll. Updates live as the
 * editor changes, so it doubles as a preview before saving.
 */
export function summarizeStructure(blocks: BlockInputPayload[], baseRent = 0): StructureSummary {
  let floors = 0;
  let units = 0;
  let monthlyRent = 0;
  let minRent = 0;
  let maxRent = 0;
  let priced = false;

  for (const block of blocks) {
    const preview = previewBlock(block);
    block.floors.forEach((floor, floorIndex) => {
      floors += 1;
      const count = preview.floors[floorIndex]?.layout.count ?? 0;
      if (count === 0) return;
      units += count;
      const rent = effectiveRent(null, floor.rentOverride, block.rentOverride, baseRent);
      monthlyRent += rent * count;
      minRent = priced ? Math.min(minRent, rent) : rent;
      maxRent = priced ? Math.max(maxRent, rent) : rent;
      priced = true;
    });
  }

  return {
    blocks: blocks.length,
    floors,
    units,
    monthlyRent,
    minRent: priced ? minRent : 0,
    maxRent: priced ? maxRent : 0,
  };
}

/**
 * Returns a list of human-readable validation errors for the structure. Every
 * rule the server enforces on save is checked here, so the UI blocks an
 * invalid save before it is sent.
 */
export function validateBlocks(blocks: BlockInputPayload[]): string[] {
  const errors: string[] = [];
  const blockNames = new Set<string>();
  for (const block of blocks) {
    const name = block.name.trim();
    if (!name) {
      errors.push("Every block needs a name.");
      continue;
    }
    const key = name.toLowerCase();
    if (blockNames.has(key)) errors.push(`Duplicate block name: ${name}`);
    blockNames.add(key);

    const preview = previewBlock(block);
    if (preview.error) {
      errors.push(preview.error);
      continue;
    }
    // Unit names are unique per block (across all of its floors).
    const seen = new Set<string>();
    for (const floor of preview.floors) {
      for (const n of floor.names) {
        const nk = n.trim().toLowerCase();
        if (seen.has(nk)) errors.push(`Duplicate unit name "${n}" in ${name}.`);
        seen.add(nk);
      }
    }
  }
  if (totalUnits(blocks) > MAX_UNITS_PER_PROPERTY) {
    errors.push(`A property may have at most ${MAX_UNITS_PER_PROPERTY} units.`);
  }
  // Same rules as the server: one floor per level, parking floors hold no units.
  for (const problem of structureProblems(blocks)) {
    if (!errors.includes(problem)) errors.push(problem);
  }
  return errors;
}

/** Floor fields whose change alters which units exist or how they are named. */
const LAYOUT_FIELDS: (keyof FloorInputPayload)[] = [
  "level",
  "purpose",
  "special",
  "unitsPerFloor",
  "duplex",
  "unitDuplex",
  "upperFloorMode",
  "spanLevels",
  "bedsPerRoom",
  "dsq",
];

export const PropertyStructureEditor = ({
  blocks,
  onChange,
  baseRent = 0,
  disabled = false,
}: PropertyStructureEditorProps) => {
  const t = useT();
  const [bulkOpen, setBulkOpen] = useState(false);
  const update = (next: BlockInputPayload[]) => onChange(next);

  const updateBlock = (blockIndex: number, patch: Partial<BlockInputPayload>) => {
    update(
      blocks.map((b, i) => {
        if (i !== blockIndex) return b;
        const next = { ...b, ...patch };
        // A parking block: every floor that follows the block holds no units.
        if ("purpose" in patch && !holdsUnits(patch.purpose)) {
          next.floors = next.floors.map((f) =>
            f.purpose == null
              ? { ...f, unitsPerFloor: 0, unitNames: [], duplex: null, unitDuplex: [] }
              : f,
          );
          next.duplex = false;
        }
        return next;
      }),
    );
  };

  const toggleBlockDuplex = (blockIndex: number) => {
    const current = blocks[blockIndex].duplex ?? false;
    // Generated names (e.g. from Bulk generate) follow the new layout.
    updateBlock(blockIndex, {
      duplex: !current,
      floors: blocks[blockIndex].floors.map((f) => ({ ...f, unitNames: [] })),
    });
  };

  const updateFloor = (
    blockIndex: number,
    floorIndex: number,
    patch: Partial<FloorInputPayload>,
  ) => {
    const changesLayout = LAYOUT_FIELDS.some((field) => field in patch);
    // A parking floor holds no units and no duplexes.
    if ("purpose" in patch) {
      const blockUse = blocks[blockIndex].purpose ?? null;
      if (!holdsUnits(patch.purpose ?? blockUse)) {
        patch = { ...patch, unitsPerFloor: 0, duplex: false, unitDuplex: [] };
      }
    }
    update(
      blocks.map((b, i) =>
        i === blockIndex
          ? {
              ...b,
              floors: b.floors.map((f, j) => {
                if (j === floorIndex) {
                  return { ...f, ...patch, ...(changesLayout ? { unitNames: [] } : {}) };
                }
                // Neighbouring floors' duplex names / slot counts depend on this floor.
                return changesLayout ? { ...f, unitNames: [] } : f;
              }),
            }
          : b,
      ),
    );
  };

  const toggleFloorDuplex = (blockIndex: number, floorIndex: number) => {
    const current = blocks[blockIndex].floors[floorIndex].duplex;
    // null/undefined inherits from block; toggle to explicit true/false
    const next = current !== true;
    updateFloor(blockIndex, floorIndex, { duplex: next });
  };

  /** Flip one unit between duplex and simplex (stored as a per-unit override). */
  const toggleUnitDuplex = (
    blockIndex: number,
    floorIndex: number,
    unitIndex: number,
    currentlyDuplex: boolean,
  ) => {
    const floor = blocks[blockIndex].floors[floorIndex];
    const overrides = [...(floor.unitDuplex ?? [])];
    while (overrides.length <= unitIndex) overrides.push(null);
    overrides[unitIndex] = !currentlyDuplex;
    updateFloor(blockIndex, floorIndex, { unitDuplex: overrides });
  };

  /** A building of floors, or houses: one row at ground level, no duplexes. */
  const setKind = (blockIndex: number, kind: BlockKind) => {
    const block = blocks[blockIndex];
    if ((block.kind ?? "building") === kind) return;
    if (kind === "houses") {
      const ground = block.floors.find((f) => f.level === 0) ?? emptyFloor();
      updateBlock(blockIndex, {
        kind,
        duplex: false,
        floors: [
          {
            ...ground,
            level: 0,
            special: null,
            duplex: null,
            unitDuplex: [],
            bedsPerRoom: 1,
            unitsPerFloor: Math.max(1, ground.unitsPerFloor ?? 0),
            houseStyle: ground.houseStyle ?? "bungalow",
            houseStoreys: ground.houseStoreys ?? HOUSE_STYLE_STOREYS.bungalow,
            unitNames: [],
          },
        ],
      });
    } else {
      updateBlock(blockIndex, {
        kind,
        floors: block.floors.map((f) => ({
          ...f,
          houseStyle: null,
          houseStoreys: null,
          unitNames: [],
        })),
      });
    }
  };

  const addBlock = () => update([...blocks, emptyBlock(blocks.length)]);
  const removeBlock = (blockIndex: number) => update(blocks.filter((_, i) => i !== blockIndex));
  /** A new floor right above the top one, or a basement right below the lowest. */
  const addFloor = (blockIndex: number, where: "above" | "below" = "above") => {
    const levels = blocks[blockIndex].floors.map((f) => f.level);
    const level =
      levels.length === 0
        ? 0
        : where === "above"
          ? Math.max(...levels) + 1
          : Math.min(...levels) - 1;
    if (level > MAX_FLOOR_LEVEL || level < MIN_FLOOR_LEVEL) return;
    const existing = blocks[blockIndex].floors.map((f) => ({ ...f, unitNames: [] }));
    const added = { ...emptyFloor(), level };
    updateBlock(blockIndex, {
      floors: sortByLevel(where === "above" ? [...existing, added] : [added, ...existing]),
    });
  };

  /** The half level between the ground floor and Floor 1. */
  const addMezzanine = (blockIndex: number) => {
    const existing = blocks[blockIndex].floors.map((f) => ({ ...f, unitNames: [] }));
    if (existing.some((f) => f.level === MEZZANINE_LEVEL)) return;
    updateBlock(blockIndex, {
      floors: sortByLevel([...existing, { ...emptyFloor(), level: MEZZANINE_LEVEL }]),
    });
  };

  /** Keep floors lowest first (the next one is the floor above), after a level is typed. */
  const sortFloors = (blockIndex: number) => {
    const floors = blocks[blockIndex].floors;
    const sorted = sortByLevel(floors);
    if (sorted.some((f, i) => f !== floors[i])) {
      updateBlock(blockIndex, { floors: sorted.map((f) => ({ ...f, unitNames: [] })) });
    }
  };
  const removeFloor = (blockIndex: number, floorIndex: number) =>
    updateBlock(blockIndex, {
      floors: blocks[blockIndex].floors
        .filter((_, j) => j !== floorIndex)
        .map((f) => ({ ...f, unitNames: [] })),
    });

  const total = totalUnits(blocks);
  const errors = validateBlocks(blocks);

  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Label className="flex items-center gap-2">
            <DoorOpen className="h-4 w-4" /> <T>{"Blocks & units"}</T>
          </Label>
          <p className="text-xs text-muted-foreground">
            <T>
              {
                "Optional. Add blocks, floors and how many units each floor holds. Units are named automatically (B1A in Basement 1, GA on the ground floor, 3A on Floor 3) and can be renamed later. Give a floor a use (homes, shops, offices, parking, storage); parking floors hold no units. A home can be a duplex (2 floors) or triplex (3 floors), come with a servant quarter (DSQ), or be hostel rooms let bed by bed. A block can also be a group of houses (bungalows, maisonettes, townhouses, villas)."
              }
            </T>
          </p>
        </div>
        <span className="shrink-0 text-xs font-medium text-muted-foreground">
          {total} <T>{"units"}</T>
        </span>
      </div>

      {blocks.map((block, blockIndex) => {
        const preview = previewBlock(block);
        const houses = block.kind === "houses";
        return (
          <div key={blockIndex} className="space-y-2 rounded-md border border-border/70 p-3">
            {/* Phones: name on its own row, rent + purpose side by side, then duplex
                and remove. Wider screens: one row. */}
            <div className="grid grid-cols-2 items-end gap-2 sm:flex">
              <div className="col-span-2 space-y-1 sm:flex-1">
                <Label htmlFor={`block-name-${blockIndex}`}>
                  <T>{"Block name"}</T>
                </Label>
                <Input
                  id={`block-name-${blockIndex}`}
                  value={block.name}
                  disabled={disabled}
                  onChange={(e) => updateBlock(blockIndex, { name: e.target.value })}
                  placeholder={t("e.g. Block A")}
                />
              </div>
              <div className="min-w-0 space-y-1 sm:w-40">
                <Label htmlFor={`block-rent-${blockIndex}`}>
                  <T>{"Rent override"}</T>
                </Label>
                <Input
                  id={`block-rent-${blockIndex}`}
                  type="number"
                  min={0}
                  disabled={disabled}
                  placeholder={baseRent ? String(baseRent) : "KES"}
                  value={block.rentOverride ?? ""}
                  onChange={(e) =>
                    updateBlock(blockIndex, {
                      rentOverride: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
              </div>
              <div className="min-w-0 space-y-1 sm:w-36">
                <Label>
                  <T>{"Use"}</T>
                </Label>
                <Select
                  value={block.purpose ?? "inherit"}
                  disabled={disabled}
                  onValueChange={(val) =>
                    updateBlock(blockIndex, {
                      purpose: val === "inherit" ? null : (val as PropertyPurpose),
                    })
                  }
                >
                  <SelectTrigger className="h-9" aria-label={`${block.name || "Block"} use`}>
                    <SelectValue placeholder={t("Same as property")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inherit">
                      <T>{"Same as property"}</T>
                    </SelectItem>
                    {PROPERTY_PURPOSES.map((p) => (
                      <SelectItem key={p} value={p}>
                        <T>{PURPOSE_LABELS[p] ?? ""}</T>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2 flex items-center justify-between gap-2 sm:contents">
                <span
                  className={`flex h-9 shrink-0 items-center gap-1.5 text-xs text-muted-foreground ${
                    houses ? "invisible" : ""
                  }`}
                >
                  <Switch
                    checked={block.duplex ?? false}
                    disabled={disabled || houses}
                    aria-label={`${block.name} duplex`}
                    onCheckedChange={() => toggleBlockDuplex(blockIndex)}
                  />
                  <T>{"Duplex"}</T>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${block.name}`}
                  disabled={disabled}
                  onClick={() => removeBlock(blockIndex)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* How this block's units are numbered: 1A / 101, with an optional prefix. */}
            <div className="grid grid-cols-2 items-end gap-2 sm:flex">
              <div className="col-span-2 min-w-0 space-y-1 sm:w-56">
                <Label htmlFor={`block-kind-${blockIndex}`}>
                  <T>{"Block type"}</T>
                </Label>
                <Select
                  value={block.kind ?? "building"}
                  disabled={disabled}
                  onValueChange={(val) => setKind(blockIndex, val as BlockKind)}
                >
                  <SelectTrigger id={`block-kind-${blockIndex}`} className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BLOCK_KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        <T>{BLOCK_KIND_LABELS[kind] ?? ""}</T>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {!houses && (
                <div className="min-w-0 space-y-1 sm:w-64">
                  <Label htmlFor={`block-numbering-${blockIndex}`}>
                    <T>{"Unit numbering"}</T>
                  </Label>
                  <Select
                    value={block.numbering ?? "letters"}
                    disabled={disabled}
                    onValueChange={(val) =>
                      updateBlock(blockIndex, {
                        numbering: val as NumberingStyle,
                        floors: block.floors.map((fl) => ({ ...fl, unitNames: [] })),
                      })
                    }
                  >
                    <SelectTrigger id={`block-numbering-${blockIndex}`} className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {NUMBERING_STYLES.map((style) => (
                        <SelectItem key={style} value={style}>
                          <T>{NUMBERING_LABELS[style] ?? ""}</T>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="min-w-0 space-y-1 sm:w-32">
                <Label htmlFor={`block-prefix-${blockIndex}`}>
                  <T>{"Prefix (optional)"}</T>
                </Label>
                <Input
                  id={`block-prefix-${blockIndex}`}
                  maxLength={6}
                  disabled={disabled}
                  placeholder={houses ? "House " : "e.g. A-"}
                  value={block.unitPrefix ?? ""}
                  onChange={(e) =>
                    updateBlock(blockIndex, {
                      unitPrefix: e.target.value.replace(/[^A-Za-z0-9-]/g, "").slice(0, 6),
                      floors: block.floors.map((fl) => ({ ...fl, unitNames: [] })),
                    })
                  }
                />
              </div>
            </div>

            <div className="space-y-2">
              {/* Shown top floor first; stored lowest first (the next one is the floor above). */}
              {[...block.floors.keys()].reverse().map((floorIndex) => {
                const floor = block.floors[floorIndex];
                const resolved = preview.floors[floorIndex];
                const layout = resolved?.layout;
                const names = resolved?.names ?? [];
                const floorLabelText = defaultFloorName(floor.level, floor.special).toLowerCase();
                const isTop = floorIndex === block.floors.length - 1;
                const floorUse = floor.purpose ?? block.purpose ?? null;
                const homes = (floorUse ?? "residential") === "residential";
                // Parking (its own use, or the block's) holds no units.
                const parking = !holdsUnits(floor.purpose ?? block.purpose ?? null);
                const hostel = (floor.bedsPerRoom ?? 1) > 1;
                const dsqNames = resolved?.dsqNames ?? [];
                const span = layout?.span ?? 2;
                if (houses) {
                  return (
                    <HousesRow
                      key={floorIndex}
                      blockIndex={blockIndex}
                      floor={floor}
                      names={names}
                      dsqCount={dsqNames.length}
                      disabled={disabled}
                      onChange={(patch) => updateFloor(blockIndex, floorIndex, patch)}
                    />
                  );
                }
                return (
                  <div
                    key={floorIndex}
                    className="space-y-2 rounded-md border border-dashed border-border/60 p-2"
                  >
                    {/* Phones: floor / label / units, then purpose + duplex, then the
                        unit names + remove. Wider screens: one row. */}
                    <div className="grid grid-cols-3 items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_110px_70px_auto_auto]">
                      <div className="space-y-1">
                        <Label htmlFor={`floor-level-${blockIndex}-${floorIndex}`}>
                          <T>{"Floor"}</T>
                        </Label>
                        <Input
                          id={`floor-level-${blockIndex}-${floorIndex}`}
                          type="number"
                          min={MIN_FLOOR_LEVEL}
                          max={MAX_FLOOR_LEVEL}
                          step={floor.level === MEZZANINE_LEVEL ? 0.5 : 1}
                          disabled={disabled || floor.level === MEZZANINE_LEVEL}
                          value={floor.level}
                          aria-describedby={`floor-name-${blockIndex}-${floorIndex}`}
                          onBlur={() => sortFloors(blockIndex)}
                          onChange={(e) =>
                            updateFloor(blockIndex, floorIndex, { level: Number(e.target.value) })
                          }
                        />
                        <p
                          id={`floor-name-${blockIndex}-${floorIndex}`}
                          className="truncate text-[11px] text-muted-foreground"
                        >
                          <T>{defaultFloorName(floor.level, floor.special)}</T>
                        </p>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`floor-label-${blockIndex}-${floorIndex}`}>
                          <T>{"Label"}</T>
                        </Label>
                        <Input
                          id={`floor-label-${blockIndex}-${floorIndex}`}
                          disabled={disabled}
                          value={floor.label ?? ""}
                          placeholder={defaultFloorName(floor.level, floor.special)}
                          onChange={(e) =>
                            updateFloor(blockIndex, floorIndex, { label: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`floor-units-${blockIndex}-${floorIndex}`}>
                          <T>
                            {hostel
                              ? "Bed spaces"
                              : layout && layout.takenByBelow > 0
                                ? "Slots"
                                : "Units"}
                          </T>
                        </Label>
                        <Input
                          id={`floor-units-${blockIndex}-${floorIndex}`}
                          type="number"
                          min={0}
                          disabled={disabled || parking}
                          value={parking ? 0 : floor.unitsPerFloor}
                          onChange={(e) =>
                            updateFloor(blockIndex, floorIndex, {
                              unitsPerFloor: Number(e.target.value),
                            })
                          }
                        />
                      </div>
                      <div className="col-span-2 min-w-0 space-y-1 sm:col-span-1">
                        <Label>
                          <T>{"Use"}</T>
                        </Label>
                        <Select
                          value={floor.purpose ?? "inherit"}
                          disabled={disabled}
                          onValueChange={(val) =>
                            updateFloor(blockIndex, floorIndex, {
                              purpose: val === "inherit" ? null : (val as PropertyPurpose),
                            })
                          }
                        >
                          <SelectTrigger className="h-9" aria-label={`Use of ${floorLabelText}`}>
                            <SelectValue placeholder={t("Same as block")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="inherit">
                              <T>{"Same as block"}</T>
                              <T>{block.purpose ? ` (${PURPOSE_LABELS[block.purpose]})` : ""}</T>
                            </SelectItem>
                            {PROPERTY_PURPOSES.map((p) => (
                              <SelectItem key={p} value={p}>
                                <T>{PURPOSE_LABELS[p] ?? ""}</T>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <span className="flex h-9 items-center gap-1 text-xs text-muted-foreground">
                        <Switch
                          checked={floor.duplex === true}
                          disabled={
                            disabled ||
                            parking ||
                            hostel ||
                            (!layout?.hasFloorAbove && floor.duplex !== true)
                          }
                          aria-label={`Duplex ${floorLabelText}`}
                          title={
                            hostel
                              ? "Hostel rooms can't be duplexes"
                              : layout?.hasFloorAbove
                                ? "Make every unit on this floor a duplex"
                                : "Not enough floors above to span into"
                          }
                          onCheckedChange={() => toggleFloorDuplex(blockIndex, floorIndex)}
                        />
                        <T>{"Duplex"}</T>
                      </span>
                      <span
                        className="col-span-2 flex h-9 min-w-0 items-center truncate text-xs text-muted-foreground sm:col-span-1"
                        title={names.join(", ")}
                      >
                        {names.length > 0
                          ? names.length > 4
                            ? `${names.slice(0, 4).join(", ")}…`
                            : names.join(", ")
                          : "—"}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="justify-self-end"
                        aria-label={t("Remove floor")}
                        disabled={disabled || block.floors.length === 1}
                        onClick={() => removeFloor(blockIndex, floorIndex)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>

                    {/* What the units on this floor are, and (top floor only) Penthouse / Rooftop. */}
                    {(!parking || isTop) && (
                      <div className="grid grid-cols-2 items-end gap-2 sm:flex">
                        {!parking && homes && (
                          <div className="min-w-0 space-y-1 sm:w-36">
                            <Label htmlFor={`floor-beds-${blockIndex}-${floorIndex}`}>
                              <T>{"Hostel rooms"}</T>
                            </Label>
                            <Select
                              value={String(floor.bedsPerRoom ?? 1)}
                              disabled={disabled}
                              onValueChange={(val) =>
                                updateFloor(blockIndex, floorIndex, {
                                  bedsPerRoom: Number(val),
                                  ...(Number(val) > 1
                                    ? { duplex: false, unitDuplex: [], dsq: "none" as DsqMode }
                                    : {}),
                                })
                              }
                            >
                              <SelectTrigger
                                id={`floor-beds-${blockIndex}-${floorIndex}`}
                                className="h-9"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {BED_OPTIONS.map((n) => (
                                  <SelectItem key={n} value={String(n)}>
                                    {n === 1 ? "Not a hostel" : `${n} beds per room`}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                        {!parking && homes && !hostel && (
                          <div className="min-w-0 space-y-1 sm:w-40">
                            <Label htmlFor={`floor-type-${blockIndex}-${floorIndex}`}>
                              <T>{"Unit type"}</T>
                            </Label>
                            <Select
                              value={floor.unitLayout ?? "none"}
                              disabled={disabled}
                              onValueChange={(val) =>
                                updateFloor(blockIndex, floorIndex, {
                                  unitLayout: val === "none" ? null : (val as UnitLayout),
                                })
                              }
                            >
                              <SelectTrigger
                                id={`floor-type-${blockIndex}-${floorIndex}`}
                                className="h-9"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">
                                  <T>{"Set per unit"}</T>
                                </SelectItem>
                                {HOME_LAYOUTS.map((l) => (
                                  <SelectItem key={l} value={l}>
                                    <T>{UNIT_LAYOUT_LABELS[l] ?? ""}</T>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                        {!parking && homes && !hostel && (
                          <div className="col-span-2 min-w-0 space-y-1 sm:col-span-1 sm:w-60">
                            <Label htmlFor={`floor-dsq-${blockIndex}-${floorIndex}`}>
                              <T>{"Servant quarter (DSQ)"}</T>
                            </Label>
                            <Select
                              value={floor.dsq ?? "none"}
                              disabled={disabled}
                              onValueChange={(val) =>
                                updateFloor(blockIndex, floorIndex, { dsq: val as DsqMode })
                              }
                            >
                              <SelectTrigger
                                id={`floor-dsq-${blockIndex}-${floorIndex}`}
                                className="h-9"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {DSQ_MODES.map((mode) => (
                                  <SelectItem key={mode} value={mode}>
                                    <T>{DSQ_MODE_LABELS[mode] ?? ""}</T>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                        {!parking && (
                          <div className="min-w-0 space-y-1 sm:w-32">
                            <Label htmlFor={`floor-area-${blockIndex}-${floorIndex}`}>
                              <T>{hostel ? "Room size (m²)" : "Size each (m²)"}</T>
                            </Label>
                            <Input
                              id={`floor-area-${blockIndex}-${floorIndex}`}
                              type="number"
                              min={0}
                              disabled={disabled}
                              placeholder={t("Optional")}
                              value={floor.unitArea ?? ""}
                              onChange={(e) =>
                                updateFloor(blockIndex, floorIndex, {
                                  unitArea: e.target.value === "" ? null : Number(e.target.value),
                                })
                              }
                            />
                          </div>
                        )}
                        {isTop && floor.level >= 1 && (
                          <div className="min-w-0 space-y-1 sm:w-40">
                            <Label htmlFor={`floor-special-${blockIndex}-${floorIndex}`}>
                              <T>{"Top level"}</T>
                            </Label>
                            <Select
                              value={floor.special ?? "none"}
                              disabled={disabled}
                              onValueChange={(val) =>
                                updateFloor(blockIndex, floorIndex, {
                                  special: val === "none" ? null : (val as FloorSpecial),
                                })
                              }
                            >
                              <SelectTrigger
                                id={`floor-special-${blockIndex}-${floorIndex}`}
                                className="h-9"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">
                                  <T>{"Ordinary floor"}</T>
                                </SelectItem>
                                {FLOOR_SPECIALS.map((sp) => (
                                  <SelectItem key={sp} value={sp}>
                                    <T>{FLOOR_SPECIAL_LABELS[sp] ?? ""}</T>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </div>
                    )}

                    {layout && layout.takenByBelow > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {layout.count === 0
                          ? "Fully taken by duplex or triplex units from below."
                          : `${layout.count} own unit(s); ${layout.takenByBelow} slot(s) taken by duplex or triplex units from below.`}
                      </p>
                    )}

                    {dsqNames.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        <T>{"Plus"}</T> {dsqNames.length}{" "}
                        <T>{"servant quarter(s) let separately:"}</T>{" "}
                        {dsqNames.length > 4
                          ? `${dsqNames.slice(0, 4).join(", ")}…`
                          : dsqNames.join(", ")}
                      </p>
                    )}

                    {hostel && (floor.unitsPerFloor ?? 0) > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {Math.floor((floor.unitsPerFloor ?? 0) / (floor.bedsPerRoom ?? 1))}{" "}
                        <T>{"room(s) of"}</T> {floor.bedsPerRoom}{" "}
                        <T>{"beds; each bed is let on its own."}</T>
                      </p>
                    )}

                    {layout &&
                      !layout.hasFloorAbove &&
                      (floor.duplex === true || floor.unitDuplex?.some((v) => v === true)) && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-destructive">
                          <T>
                            {span === 3
                              ? "Triplexes need two floors above this one."
                              : "The top floor cannot hold duplex units (there is no floor above)."}
                          </T>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={disabled}
                            onClick={() =>
                              updateFloor(blockIndex, floorIndex, {
                                duplex: floor.duplex === true ? false : floor.duplex,
                                unitDuplex: [],
                              })
                            }
                          >
                            <T>{"Make all single floor"}</T>
                          </Button>
                        </div>
                      )}

                    {layout?.hasFloorAbove && !hostel && names.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">
                          <T>{"Tap a unit to switch it between"}</T>{" "}
                          <T>{span === 3 ? "triplex" : "duplex"}</T> <T>{"and single floor."}</T>
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {names.map((unitName, unitIndex) => {
                            const isDuplex = layout.duplexFlags[unitIndex] === true;
                            return (
                              <button
                                key={`${unitName}-${unitIndex}`}
                                type="button"
                                disabled={disabled}
                                aria-pressed={isDuplex}
                                aria-label={`${unitName}: ${isDuplex ? (span === 3 ? "triplex" : "duplex") : "single floor"}`}
                                onClick={() =>
                                  toggleUnitDuplex(blockIndex, floorIndex, unitIndex, isDuplex)
                                }
                                className={`rounded-md border px-2 py-0.5 text-xs transition-colors disabled:opacity-50 ${
                                  isDuplex
                                    ? "border-primary bg-primary/10 text-primary"
                                    : "border-border text-muted-foreground hover:bg-muted"
                                }`}
                              >
                                {unitName}
                                <span className="ml-1 opacity-70">
                                  {isDuplex ? (span === 3 ? "T" : "D") : "S"}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {layout && layout.duplexCount > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Label
                          htmlFor={`floor-span-${blockIndex}-${floorIndex}`}
                          className="text-xs"
                        >
                          <T>{"Each spans"}</T>
                        </Label>
                        <Select
                          value={String(span)}
                          disabled={disabled}
                          onValueChange={(val) =>
                            updateFloor(blockIndex, floorIndex, { spanLevels: Number(val) })
                          }
                        >
                          <SelectTrigger
                            id={`floor-span-${blockIndex}-${floorIndex}`}
                            className="h-8 w-44"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="2">
                              <T>{"2 floors (duplex)"}</T>
                            </SelectItem>
                            <SelectItem value="3">
                              <T>{"3 floors (triplex)"}</T>
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        <Label
                          htmlFor={`floor-upper-${blockIndex}-${floorIndex}`}
                          className="text-xs"
                        >
                          <T>{span === 3 ? "Floors" : "Floor"}</T> <T>{"above these"}</T>{" "}
                          {layout.duplexCount} <T>{span === 3 ? "triplex" : "duplex"}</T>{" "}
                          <T>{"unit(s)"}</T>
                        </Label>
                        <Select
                          value={layout.upperFloorMode}
                          disabled={disabled}
                          onValueChange={(val) =>
                            updateFloor(blockIndex, floorIndex, {
                              upperFloorMode: val as UpperFloorMode,
                            })
                          }
                        >
                          <SelectTrigger
                            id={`floor-upper-${blockIndex}-${floorIndex}`}
                            className="h-8 w-full sm:w-64"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {UPPER_FLOOR_MODES.map((mode) => (
                              <SelectItem key={mode} value={mode}>
                                <T>{UPPER_FLOOR_MODE_LABELS[mode] ?? ""}</T>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                );
              })}
              {/* Above the top floor, or a basement below the lowest (down to Basement 5). */}
              {!houses && (
                <div className="grid grid-cols-2 gap-2 sm:flex">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      disabled ||
                      Math.max(...block.floors.map((f) => f.level), -Infinity) >= MAX_FLOOR_LEVEL
                    }
                    onClick={() => addFloor(blockIndex, "above")}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" /> <T>{"Add floor above"}</T>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      disabled ||
                      Math.min(...block.floors.map((f) => f.level), Infinity) <= MIN_FLOOR_LEVEL
                    }
                    onClick={() => addFloor(blockIndex, "below")}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" /> <T>{"Add basement"}</T>
                  </Button>
                  {!block.floors.some((fl) => fl.level === MEZZANINE_LEVEL) &&
                    block.floors.some((fl) => fl.level === 0) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={disabled}
                        onClick={() => addMezzanine(blockIndex)}
                      >
                        <Plus className="mr-1 h-3.5 w-3.5" /> <T>{"Add mezzanine"}</T>
                      </Button>
                    )}
                </div>
              )}
            </div>
          </div>
        );
      })}

      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={addBlock}>
        <Plus className="mr-1 h-3.5 w-3.5" /> <T>{"Add block"}</T>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => setBulkOpen(true)}
        data-testid="bulk-generate-button"
      >
        <Wand2 className="mr-1 h-3.5 w-3.5" /> <T>{"Bulk generate"}</T>
      </Button>

      <BulkGenerateDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        blocks={blocks}
        onChange={update}
        disabled={disabled}
      />

      {errors.length > 0 && (
        <ul className="list-inside list-disc text-xs text-destructive">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
};

export interface PropertyStructurePreviewProps {
  blocks: BlockInputPayload[];
}

/**
 * Read-only rendering of a saved block/floor structure. This is what the
 * structure page shows by default; the editable {@link PropertyStructureEditor}
 * is only revealed after the user clicks Edit.
 */
export function PropertyStructurePreview({ blocks }: PropertyStructurePreviewProps) {
  const currency = useScopeCurrency();
  if (blocks.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        <DoorOpen className="mx-auto mb-2 h-6 w-6 opacity-50" />
        <T>{"No blocks yet. Click"}</T>{" "}
        <span className="font-medium text-foreground">
          <T>{"Edit"}</T>
        </span>{" "}
        <T>{"to add blocks and floors."}</T>
      </div>
    );
  }

  return (
    <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
      {blocks.map((block, blockIndex) => {
        const preview = previewBlock(block);
        return (
          <div key={block.id ?? blockIndex} className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{block.name || `Block ${blockIndex + 1}`}</span>
              {block.kind === "houses" && (
                <Badge variant="outline" className="text-xs">
                  <T>{"Houses"}</T>
                </Badge>
              )}
              {block.purpose != null && (
                <Badge variant="outline" className="text-xs">
                  <T>{PURPOSE_LABELS[block.purpose] ?? ""}</T>
                </Badge>
              )}
              {block.rentOverride != null && (
                <Badge variant="secondary">
                  <T>{"Rent"}</T> {formatMoney(block.rentOverride, currency)}
                </Badge>
              )}
            </div>
            <ul className="space-y-1.5">
              {/* Top floor first, basements last, as you'd see the building. */}
              {block.floors
                .map((floor, floorIndex) => ({ floor, floorIndex }))
                .sort((x, y) => y.floor.level - x.floor.level)
                .map(({ floor, floorIndex }) => {
                  const resolved = preview.floors[floorIndex];
                  const names = resolved?.names ?? [];
                  const duplexCount = resolved?.layout.duplexCount ?? 0;
                  const takenByBelow = resolved?.layout.takenByBelow ?? 0;
                  const floorLabel =
                    block.kind === "houses"
                      ? [
                          floor.houseStyle ? HOUSE_STYLE_LABELS[floor.houseStyle] : "Houses",
                          floor.houseStoreys ? `${floor.houseStoreys} storey(s)` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : floorName(floor.level, floor.label, floor.special);
                  const dsqCount = resolved?.dsqNames.length ?? 0;
                  const span = resolved?.layout.span ?? 2;
                  const beds = floor.bedsPerRoom ?? 1;
                  return (
                    <li
                      key={floor.id ?? floorIndex}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm"
                    >
                      <span className="text-muted-foreground">
                        <T>{floorLabel}</T>
                        {floor.purpose != null && (
                          <span className="ml-2 text-xs">
                            · <T>{PURPOSE_LABELS[floor.purpose] ?? ""}</T>
                          </span>
                        )}
                        {floor.rentOverride != null && (
                          <span className="ml-2 text-xs">
                            <T>{"· rent"}</T> {formatMoney(floor.rentOverride, currency)}
                          </span>
                        )}
                        {duplexCount > 0 && (
                          <span className="ml-2 text-xs">
                            · {duplexCount} <T>{span === 3 ? "triplex" : "duplex"}</T>,{" "}
                            {names.length - duplexCount} <T>{"single floor"}</T>
                          </span>
                        )}
                        {floor.unitLayout != null && beds <= 1 && (
                          <span className="ml-2 text-xs">
                            · <T>{UNIT_LAYOUT_LABELS[floor.unitLayout] ?? ""}</T>
                          </span>
                        )}
                        {beds > 1 && (
                          <span className="ml-2 text-xs">
                            <T>{"· hostel,"}</T> {beds} <T>{"beds per room"}</T>
                          </span>
                        )}
                        {floor.dsq === "included" && (
                          <span className="ml-2 text-xs">
                            <T>{"· with DSQ"}</T>
                          </span>
                        )}
                        {dsqCount > 0 && (
                          <span className="ml-2 text-xs">
                            · + {dsqCount} <T>{"DSQ let separately"}</T>
                          </span>
                        )}
                      </span>
                      <span className="text-muted-foreground">
                        {names.length === 0
                          ? takenByBelow > 0
                            ? "Taken by duplex or triplex units below"
                            : "No units"
                          : `${names.length} ${names.length === 1 ? "unit" : "units"} · ${
                              names.length > 6
                                ? `${names.slice(0, 6).join(", ")}…`
                                : names.join(", ")
                            }`}
                      </span>
                    </li>
                  );
                })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

interface HousesRowProps {
  blockIndex: number;
  floor: FloorInputPayload;
  names: string[];
  dsqCount: number;
  disabled: boolean;
  onChange: (patch: Partial<FloorInputPayload>) => void;
}

/** A group of houses: how many, their style, storeys, bedrooms, size and DSQ. */
function HousesRow({ blockIndex, floor, names, dsqCount, disabled, onChange }: HousesRowProps) {
  const t = useT();
  const id = (name: string) => `houses-${name}-${blockIndex}`;
  return (
    <div className="space-y-2 rounded-md border border-dashed border-border/60 p-2">
      <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
        <div className="min-w-0 space-y-1 sm:w-24">
          <Label htmlFor={id("count")}>
            <T>{"Houses"}</T>
          </Label>
          <Input
            id={id("count")}
            type="number"
            min={1}
            disabled={disabled}
            value={floor.unitsPerFloor}
            onChange={(e) => onChange({ unitsPerFloor: Number(e.target.value) })}
          />
        </div>
        <div className="min-w-0 space-y-1 sm:w-40">
          <Label htmlFor={id("style")}>
            <T>{"Style"}</T>
          </Label>
          <Select
            value={floor.houseStyle ?? "bungalow"}
            disabled={disabled}
            onValueChange={(val) =>
              onChange({
                houseStyle: val as HouseStyle,
                houseStoreys: HOUSE_STYLE_STOREYS[val as HouseStyle],
              })
            }
          >
            <SelectTrigger id={id("style")} className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HOUSE_STYLES.map((style) => (
                <SelectItem key={style} value={style}>
                  <T>{HOUSE_STYLE_LABELS[style] ?? ""}</T>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1 sm:w-28">
          <Label htmlFor={id("storeys")}>
            <T>{"Storeys"}</T>
          </Label>
          <Select
            value={String(floor.houseStoreys ?? 1)}
            disabled={disabled}
            onValueChange={(val) => onChange({ houseStoreys: Number(val) })}
          >
            <SelectTrigger id={id("storeys")} className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[1, 2, 3].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1 sm:w-40">
          <Label htmlFor={id("type")}>
            <T>{"Bedrooms"}</T>
          </Label>
          <Select
            value={floor.unitLayout ?? "none"}
            disabled={disabled}
            onValueChange={(val) =>
              onChange({ unitLayout: val === "none" ? null : (val as UnitLayout) })
            }
          >
            <SelectTrigger id={id("type")} className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">
                <T>{"Set per house"}</T>
              </SelectItem>
              {HOME_LAYOUTS.map((l) => (
                <SelectItem key={l} value={l}>
                  <T>{UNIT_LAYOUT_LABELS[l] ?? ""}</T>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 min-w-0 space-y-1 sm:col-span-1 sm:w-60">
          <Label htmlFor={id("dsq")}>
            <T>{"Servant quarter (DSQ)"}</T>
          </Label>
          <Select
            value={floor.dsq ?? "none"}
            disabled={disabled}
            onValueChange={(val) => onChange({ dsq: val as DsqMode })}
          >
            <SelectTrigger id={id("dsq")} className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DSQ_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  <T>{DSQ_MODE_LABELS[mode] ?? ""}</T>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1 sm:w-28">
          <Label htmlFor={id("area")}>
            <T>{"Size (m²)"}</T>
          </Label>
          <Input
            id={id("area")}
            type="number"
            min={0}
            disabled={disabled}
            placeholder={t("Optional")}
            value={floor.unitArea ?? ""}
            onChange={(e) =>
              onChange({ unitArea: e.target.value === "" ? null : Number(e.target.value) })
            }
          />
        </div>
      </div>
      <p className="truncate text-xs text-muted-foreground" title={names.join(", ")}>
        {names.length > 0
          ? names.length > 5
            ? `${names.slice(0, 5).join(", ")}…`
            : names.join(", ")
          : "—"}
        {dsqCount > 0 ? ` · + ${dsqCount} DSQ let separately` : ""}
      </p>
    </div>
  );
}
