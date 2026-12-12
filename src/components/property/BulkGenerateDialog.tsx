"use client";

import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { useScopeCurrency } from "@/components/money/currency-scope";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import type { BlockInputPayload } from "@/hooks/use-properties";
import {
  DSQ_MODE_LABELS,
  DSQ_MODES,
  type DsqMode,
  HOME_LAYOUTS,
  HOUSE_STYLE_LABELS,
  HOUSE_STYLE_STOREYS,
  HOUSE_STYLES,
  type HouseStyle,
  KITCHEN_LABELS,
  KITCHEN_TYPES,
  type KitchenType,
  MAX_BEDS_PER_ROOM,
  MAX_ENSUITES,
  NUMBERING_LABELS,
  NUMBERING_STYLES,
  type NumberingStyle,
  SHARED_ROOM_FEATURES,
  UNIT_FEATURE_LABELS,
  UNIT_FEATURES,
  UNIT_LAYOUT_DEFAULTS,
  UNIT_LAYOUT_LABELS,
  type UnitFeature,
  type UnitLayout,
  withSharedRoom,
} from "@/lib/building";
import {
  type BuildingSpec,
  buildingBlock,
  buildingSpecProblems,
  describeBuilding,
  type HomeDetails,
  type LevelGroup,
} from "@/lib/building-generator";
import { inCurrency } from "@/lib/currency";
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
import { useT } from "@/lib/i18n/client";
import { bulkStartSpec, type TypePreset } from "@/lib/property-type-presets";
import { MAX_UNITS_PER_PROPERTY, structureProblems } from "@/lib/schemas/structure";
import { countPreviewUnits } from "@/lib/structure-preview";

interface BulkGenerateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blocks: BlockInputPayload[];
  onChange: (blocks: BlockInputPayload[]) => void;
  disabled?: boolean;
  /** The property type's preset: where the description starts (decision 2026-12-12). */
  preset?: TypePreset | null;
}

/** First "Block X" name not already used on the property. */
export function nextBlockName(blocks: BlockInputPayload[]): string {
  const used = new Set(blocks.map((block) => block.name.trim().toLowerCase()));
  for (let i = 0; i < 26 * 27; i += 1) {
    const letter =
      i < 26
        ? String.fromCharCode(65 + i)
        : `${String.fromCharCode(64 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`;
    const candidate = `Block ${letter}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `Block ${blocks.length + 1}`;
}

const homes = (units: number, layout: UnitLayout | null = null): LevelGroup => ({
  use: "residential",
  units,
  layout,
});

/** A home type changed: a single room starts sharing its bathroom and toilet, as in the editor. */
const withLayout = (details: HomeDetails | null | undefined, layout: UnitLayout | null) =>
  layout === "single" && details?.features != null
    ? { ...details, features: withSharedRoom(details.features) }
    : (details ?? null);

/**
 * Bathrooms, kitchen and features every home in a group starts with (client
 * decisions 2026-12-12); each home can be changed later in the floor's plan.
 */
function HomeDetailsFields({
  id,
  layout,
  details,
  onChange,
  disabled,
}: {
  id: string;
  layout: UnitLayout | null | undefined;
  details: HomeDetails | null | undefined;
  onChange: (next: HomeDetails) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const own = details ?? {};
  const defaults = layout ? UNIT_LAYOUT_DEFAULTS[layout] : null;
  const features: UnitFeature[] =
    own.features ?? (layout === "single" ? [...SHARED_ROOM_FEATURES] : []);
  const count = (raw: string, max: number) =>
    raw === "" ? null : Math.max(0, Math.min(max, Math.floor(Number(raw)) || 0));
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor={`${id}-baths`}>
            <T>{"Common bathrooms"}</T>
          </Label>
          <Input
            id={`${id}-baths`}
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_ENSUITES}
            disabled={disabled}
            placeholder={defaults ? String(defaults.baths) : t("Optional")}
            value={own.baths ?? ""}
            onChange={(e) => onChange({ ...own, baths: count(e.target.value, MAX_ENSUITES) })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-ensuites`}>
            <T>{"En-suite bedrooms"}</T>
          </Label>
          <Input
            id={`${id}-ensuites`}
            type="number"
            inputMode="numeric"
            min={0}
            max={defaults?.beds ?? MAX_ENSUITES}
            disabled={disabled || defaults?.beds === 0}
            placeholder="0"
            value={own.ensuites ?? ""}
            onChange={(e) =>
              onChange({ ...own, ensuites: count(e.target.value, defaults?.beds ?? MAX_ENSUITES) })
            }
          />
        </div>
        <div className="col-span-2 min-w-0 space-y-1">
          <Label htmlFor={`${id}-kitchen`}>
            <T>{"Kitchen"}</T>
          </Label>
          <Select
            value={own.kitchen ?? "none"}
            disabled={disabled}
            onValueChange={(v) =>
              onChange({ ...own, kitchen: v === "none" ? null : (v as KitchenType) })
            }
          >
            <SelectTrigger id={`${id}-kitchen`} className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">
                <T>{"Kitchen not said"}</T>
              </SelectItem>
              {KITCHEN_TYPES.map((k) => (
                <SelectItem key={k} value={k}>
                  <T>{KITCHEN_LABELS[k]}</T>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs">
        {UNIT_FEATURES.map((feature) => {
          const on = features.includes(feature);
          return (
            <button
              key={feature}
              type="button"
              disabled={disabled}
              aria-pressed={on}
              onClick={() =>
                onChange({
                  ...own,
                  features: on ? features.filter((f) => f !== feature) : [...features, feature],
                })
              }
              className={`rounded-md border px-2 py-1 transition-colors disabled:opacity-50 ${
                on
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:bg-muted"
              }`}
            >
              <T>{UNIT_FEATURE_LABELS[feature]}</T>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        <T>{"Every home here starts with these. Change any home later in the floor's plan."}</T>
      </p>
    </div>
  );
}

const num = (value: string) => (value === "" ? 0 : Number(value));
const optNum = (value: string) => (value === "" ? null : Number(value));

/** The use, units, type, size and rent of one group of levels. */
function GroupFields({
  id,
  group,
  onChange,
  disabled,
  uses = PROPERTY_PURPOSES,
  unitsLabel = "Units per level",
}: {
  id: string;
  group: LevelGroup;
  onChange: (next: LevelGroup) => void;
  disabled?: boolean;
  uses?: readonly PropertyPurpose[];
  unitsLabel?: string;
}) {
  const currency = useScopeCurrency();
  const t = useT();
  const parking = !holdsUnits(group.use);
  const isHomes = group.use === "residential";
  const beds = isHomes ? (group.bedsPerRoom ?? 1) : 1;
  const hostel = beds > 1;
  // A building's servant quarters open on request (client 2026-12-12: houses first).
  const [dsqShown, setDsqShown] = useState(false);
  const showDsq = dsqShown || (group.dsq ?? "none") !== "none";
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-use`}>
            <T>{"Use"}</T>
          </Label>
          <Select
            value={group.use}
            disabled={disabled}
            onValueChange={(v) => onChange({ ...group, use: v as PropertyPurpose })}
          >
            <SelectTrigger id={`${id}-use`} className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {uses.map((p) => (
                <SelectItem key={p} value={p}>
                  <T>{PURPOSE_LABELS[p] ?? ""}</T>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {parking ? (
          <p className="col-span-2 self-end pb-2 text-xs text-muted-foreground sm:col-span-3">
            <T>{"Parking levels hold no units."}</T>
          </p>
        ) : (
          <>
            <div className="space-y-1">
              <Label htmlFor={`${id}-units`}>{hostel ? "Bed spaces per level" : unitsLabel}</Label>
              <Input
                id={`${id}-units`}
                type="number"
                min={0}
                max={200}
                disabled={disabled}
                value={group.units}
                onChange={(e) => onChange({ ...group, units: num(e.target.value) })}
              />
            </div>
            {isHomes && (
              <div className="min-w-0 space-y-1">
                <Label htmlFor={`${id}-beds`}>
                  <T>{"Hostel rooms"}</T>
                </Label>
                <Select
                  value={String(beds)}
                  disabled={disabled}
                  onValueChange={(v) =>
                    onChange({
                      ...group,
                      bedsPerRoom: Number(v),
                      ...(Number(v) > 1 ? { dsq: "none" as DsqMode, layout: null } : {}),
                    })
                  }
                >
                  <SelectTrigger id={`${id}-beds`} className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: MAX_BEDS_PER_ROOM }, (_, i) => i + 1).map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n === 1 ? "Not a hostel" : `${n} beds per room`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {isHomes && !hostel && showDsq && (
              <div className="min-w-0 space-y-1">
                <Label htmlFor={`${id}-dsq`}>
                  <T>{"Servant quarter"}</T>
                </Label>
                <Select
                  value={group.dsq ?? "none"}
                  disabled={disabled}
                  onValueChange={(v) => onChange({ ...group, dsq: v as DsqMode })}
                >
                  <SelectTrigger id={`${id}-dsq`} className="h-9">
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
            {isHomes && !hostel && (
              <div className="min-w-0 space-y-1">
                <Label htmlFor={`${id}-type`}>
                  <T>{"Unit type"}</T>
                </Label>
                <Select
                  value={group.layout ?? "none"}
                  disabled={disabled}
                  onValueChange={(v) => {
                    const layout = v === "none" ? null : (v as UnitLayout);
                    onChange({ ...group, layout, details: withLayout(group.details, layout) });
                  }}
                >
                  <SelectTrigger id={`${id}-type`} className="h-9">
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
            <div className="space-y-1">
              <Label htmlFor={`${id}-area`}>
                <T>{hostel ? "Room size (m²)" : "Size each (m²)"}</T>
              </Label>
              <Input
                id={`${id}-area`}
                type="number"
                min={0}
                disabled={disabled}
                placeholder={t("Optional")}
                value={group.area ?? ""}
                onChange={(e) => onChange({ ...group, area: optNum(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${id}-rent`}>
                {inCurrency(t(hostel ? "Rent per bed (KES)" : "Rent each (KES)"), currency)}
              </Label>
              <Input
                id={`${id}-rent`}
                type="number"
                min={0}
                disabled={disabled}
                placeholder={t("Property rent")}
                value={group.rent ?? ""}
                onChange={(e) => onChange({ ...group, rent: optNum(e.target.value) })}
              />
            </div>
            {isHomes && !hostel && !showDsq && (
              <div className="col-span-2 flex items-end sm:col-span-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9 px-2 text-xs"
                  disabled={disabled}
                  onClick={() => setDsqShown(true)}
                >
                  <T>{"Add servant quarter (DSQ)"}</T>
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      {isHomes && !hostel && (
        <HomeDetailsFields
          id={`${id}-home`}
          layout={group.layout}
          details={group.details}
          disabled={disabled}
          onChange={(details) => onChange({ ...group, details })}
        />
      )}
    </div>
  );
}

function Section({
  title,
  hint,
  children,
  enabled,
  onToggle,
  disabled,
}: {
  title: string;
  hint?: string;
  children?: React.ReactNode;
  enabled?: boolean;
  onToggle?: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-border p-3">
      <legend className="flex items-center gap-2 px-1 text-sm font-medium">
        {onToggle && (
          <Switch
            checked={Boolean(enabled)}
            disabled={disabled}
            aria-label={title}
            onCheckedChange={(v) => onToggle(Boolean(v))}
          />
        )}
        {title}
      </legend>
      {hint && (
        <p className="-mt-1 text-xs text-muted-foreground">
          <T>{hint ?? ""}</T>
        </p>
      )}
      {(onToggle ? enabled : true) && children}
    </fieldset>
  );
}

/**
 * Describe a building the way an architect does (basements, ground floor,
 * mezzanine, upper floors, penthouse or rooftop) and add it as a new block.
 * Existing blocks are never replaced; everything stays editable afterwards.
 */
export function BulkGenerateDialog({
  open,
  onOpenChange,
  blocks,
  onChange,
  disabled = false,
  preset = null,
}: BulkGenerateDialogProps) {
  const currency = useScopeCurrency();
  const t = useT();
  const [spec, setSpec] = useState<BuildingSpec>(() =>
    bulkStartSpec(preset, nextBlockName(blocks)),
  );
  // Another property type: start again from its preset.
  const presetKey = JSON.stringify(preset ?? null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: restart only when the type changes
  useEffect(() => {
    setSpec(bulkStartSpec(preset, nextBlockName(blocks)));
  }, [presetKey]);
  const [errors, setErrors] = useState<string[]>([]);
  const set = (patch: Partial<BuildingSpec>) => setSpec((s) => ({ ...s, ...patch }));

  // Each time the dialog opens, suggest a block name that is not taken yet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only re-run on open
  useEffect(() => {
    if (!open) return;
    setSpec((s) => ({ ...s, name: nextBlockName(blocks) }));
    setErrors([]);
  }, [open]);

  const summary = describeBuilding(spec);

  const handleGenerate = () => {
    const problems = buildingSpecProblems(spec);
    const taken = blocks.some(
      (b) => b.name.trim().toLowerCase() === spec.name.trim().toLowerCase(),
    );
    if (taken) {
      problems.push(
        `A block named "${spec.name.trim()}" already exists. Choose a new name — bulk generate only adds blocks.`,
      );
    }
    const block = buildingBlock(spec);
    if (problems.length === 0) {
      problems.push(...structureProblems([block]));
      if (summary.error) problems.push(summary.error);
      const existing = blocks.reduce((sum, b) => sum + countPreviewUnits(b), 0);
      if (existing + summary.units > MAX_UNITS_PER_PROPERTY) {
        problems.push(
          `A property may have at most ${MAX_UNITS_PER_PROPERTY} units (this would make ${existing + summary.units}).`,
        );
      }
    }
    if (problems.length > 0) {
      setErrors(problems);
      return;
    }
    onChange([...blocks, block]);
    setErrors([]);
    onOpenChange(false);
  };

  const nonParking = PROPERTY_PURPOSES.filter((p) => p !== "parking");
  const houses = spec.kind === "houses";
  const h = spec.houses ?? {
    count: 6,
    style: (preset?.houseStyle ?? "bungalow") as HouseStyle,
    storeys: HOUSE_STYLE_STOREYS[preset?.houseStyle ?? "bungalow"],
    layout: "3br" as UnitLayout,
    area: null,
    rent: null,
    dsq: "none" as DsqMode,
  };
  const setHouses = (patch: Partial<typeof h>) => set({ houses: { ...h, ...patch } });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <T>{"Generate a block"}</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              {
                "Describe the building level by level. It is added as a new block; existing blocks are never changed, and every floor and unit can be edited afterwards."
              }
            </T>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_6rem]">
            <div className="col-span-2 space-y-1 sm:col-span-1">
              <Label htmlFor="bulk-block-name">
                <T>{"Block name"}</T>
              </Label>
              <Input
                id="bulk-block-name"
                value={spec.name}
                disabled={disabled}
                onChange={(e) => set({ name: e.target.value })}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="bulk-kind">
                <T>{"Block type"}</T>
              </Label>
              <Select
                value={houses ? "houses" : "building"}
                disabled={disabled}
                onValueChange={(v) =>
                  set(v === "houses" ? { kind: "houses", houses: h } : { kind: "building" })
                }
              >
                <SelectTrigger id="bulk-kind" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="building">
                    <T>{"Building (floors)"}</T>
                  </SelectItem>
                  <SelectItem value="houses">
                    <T>{"Houses (estate or compound)"}</T>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            {!houses && (
              <div className="min-w-0 space-y-1">
                <Label htmlFor="bulk-numbering">
                  <T>{"Unit numbering"}</T>
                </Label>
                <Select
                  value={spec.numbering}
                  disabled={disabled}
                  onValueChange={(v) => set({ numbering: v as NumberingStyle })}
                >
                  <SelectTrigger id="bulk-numbering" className="h-9">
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
            <div className="space-y-1">
              <Label htmlFor="bulk-prefix">
                <T>{"Prefix"}</T>
              </Label>
              <Input
                id="bulk-prefix"
                maxLength={6}
                placeholder={houses ? `${t("House")} ` : t("e.g. A-")}
                disabled={disabled}
                value={spec.prefix}
                onChange={(e) =>
                  set({ prefix: e.target.value.replace(/[^A-Za-z0-9-]/g, "").slice(0, 6) })
                }
              />
            </div>
          </div>

          {houses && (
            <Section title={t("Houses")} hint="Each house is one unit: House 1, House 2…">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="space-y-1">
                  <Label htmlFor="bulk-houses-count">
                    <T>{"How many"}</T>
                  </Label>
                  <Input
                    id="bulk-houses-count"
                    type="number"
                    min={1}
                    max={500}
                    disabled={disabled}
                    value={h.count}
                    onChange={(e) => setHouses({ count: num(e.target.value) })}
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="bulk-houses-style">
                    <T>{"Style"}</T>
                  </Label>
                  <Select
                    value={h.style}
                    disabled={disabled}
                    onValueChange={(v) =>
                      setHouses({
                        style: v as HouseStyle,
                        storeys: HOUSE_STYLE_STOREYS[v as HouseStyle],
                      })
                    }
                  >
                    <SelectTrigger id="bulk-houses-style" className="h-9">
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
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="bulk-houses-storeys">
                    <T>{"Storeys"}</T>
                  </Label>
                  <Select
                    value={String(h.storeys)}
                    disabled={disabled}
                    onValueChange={(v) => setHouses({ storeys: Number(v) })}
                  >
                    <SelectTrigger id="bulk-houses-storeys" className="h-9">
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
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="bulk-houses-type">
                    <T>{"Bedrooms"}</T>
                  </Label>
                  <Select
                    value={h.layout ?? "none"}
                    disabled={disabled}
                    onValueChange={(v) => {
                      const layout = v === "none" ? null : (v as UnitLayout);
                      setHouses({ layout, details: withLayout(h.details, layout) });
                    }}
                  >
                    <SelectTrigger id="bulk-houses-type" className="h-9">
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
                <div className="col-span-2 min-w-0 space-y-1">
                  <Label htmlFor="bulk-houses-dsq">
                    <T>{"Servant quarter"}</T>
                  </Label>
                  <Select
                    value={h.dsq ?? "none"}
                    disabled={disabled}
                    onValueChange={(v) => setHouses({ dsq: v as DsqMode })}
                  >
                    <SelectTrigger id="bulk-houses-dsq" className="h-9">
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
                <div className="space-y-1">
                  <Label htmlFor="bulk-houses-area">
                    <T>{"Size (m²)"}</T>
                  </Label>
                  <Input
                    id="bulk-houses-area"
                    type="number"
                    min={0}
                    disabled={disabled}
                    placeholder={t("Optional")}
                    value={h.area ?? ""}
                    onChange={(e) => setHouses({ area: optNum(e.target.value) })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bulk-houses-rent">
                    {inCurrency(t("Rent each (KES)"), currency)}
                  </Label>
                  <Input
                    id="bulk-houses-rent"
                    type="number"
                    min={0}
                    disabled={disabled}
                    placeholder={t("Property rent")}
                    value={h.rent ?? ""}
                    onChange={(e) => setHouses({ rent: optNum(e.target.value) })}
                  />
                </div>
              </div>
              <HomeDetailsFields
                id="bulk-houses-home"
                layout={h.layout}
                details={h.details}
                disabled={disabled}
                onChange={(details) => setHouses({ details })}
              />
            </Section>
          )}

          {!houses && (
            <>
              <Section
                title={t("Top level: penthouse or rooftop")}
                hint="An extra level above the upper floors."
                enabled={spec.top !== null}
                disabled={disabled}
                onToggle={(on) =>
                  set({ top: on ? { kind: "penthouse", group: homes(2, "3br") } : null })
                }
              >
                {spec.top && (
                  <div className="space-y-3">
                    <div className="max-w-xs space-y-1">
                      <Label htmlFor="bulk-top-kind">
                        <T>{"It is a"}</T>
                      </Label>
                      <Select
                        value={spec.top.kind}
                        disabled={disabled}
                        onValueChange={(v) =>
                          set({
                            top: {
                              kind: v as "penthouse" | "rooftop",
                              group:
                                v === "rooftop"
                                  ? { use: "other", units: 0 }
                                  : (spec.top?.group ?? homes(2, "3br")),
                            },
                          })
                        }
                      >
                        <SelectTrigger id="bulk-top-kind" className="h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="penthouse">
                            <T>{"Penthouse (homes)"}</T>
                          </SelectItem>
                          <SelectItem value="rooftop">
                            <T>{"Rooftop (terrace, bar, nothing rentable…)"}</T>
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <GroupFields
                      id="bulk-top"
                      group={spec.top.group}
                      uses={nonParking}
                      disabled={disabled}
                      onChange={(group) => spec.top && set({ top: { ...spec.top, group } })}
                    />
                  </div>
                )}
              </Section>

              <Section title={t("Upper floors")} hint="Floor 1 and above.">
                <div className="max-w-[10rem] space-y-1">
                  <Label htmlFor="bulk-upper-count">
                    <T>{"How many"}</T>
                  </Label>
                  <Input
                    id="bulk-upper-count"
                    type="number"
                    min={0}
                    max={199}
                    disabled={disabled}
                    value={spec.upperFloors}
                    onChange={(e) => set({ upperFloors: num(e.target.value) })}
                  />
                </div>
                {spec.upperFloors > 0 && (
                  <GroupFields
                    id="bulk-upper"
                    group={spec.upper}
                    uses={nonParking}
                    disabled={disabled}
                    onChange={(upper) => set({ upper })}
                  />
                )}
                {spec.upperFloors > 0 && (
                  <div className="space-y-3 rounded-lg bg-muted/40 p-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        id="bulk-lower-on"
                        checked={spec.lowerUpper !== null}
                        disabled={disabled}
                        onCheckedChange={(on) =>
                          set({
                            lowerUpper: on
                              ? { use: "commercial", units: 4, upTo: 1, area: null, rent: null }
                              : null,
                          })
                        }
                      />
                      <Label htmlFor="bulk-lower-on">
                        <T>{"Shops, stalls or offices on the lower upper floors"}</T>
                      </Label>
                    </div>
                    {spec.lowerUpper && (
                      <>
                        <div className="max-w-xs space-y-1">
                          <Label htmlFor="bulk-lower-top">
                            <T>{"From Floor 1 up to"}</T>
                          </Label>
                          <Select
                            value={String(spec.lowerUpper.upTo)}
                            disabled={disabled}
                            onValueChange={(v) =>
                              spec.lowerUpper &&
                              set({ lowerUpper: { ...spec.lowerUpper, upTo: Number(v) } })
                            }
                          >
                            <SelectTrigger id="bulk-lower-top" className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {Array.from(
                                { length: Math.min(spec.upperFloors, 60) },
                                (_, i) => i + 1,
                              ).map((level) => (
                                <SelectItem key={level} value={String(level)}>
                                  <T>{"Floor"}</T> {level}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <GroupFields
                          id="bulk-lower"
                          group={spec.lowerUpper}
                          uses={["commercial", "stall", "office", "storage", "other"]}
                          disabled={disabled}
                          onChange={(g) =>
                            spec.lowerUpper && set({ lowerUpper: { ...spec.lowerUpper, ...g } })
                          }
                        />
                      </>
                    )}
                  </div>
                )}
                {spec.upperFloors > 1 && spec.upper.use === "residential" && (
                  <div className="space-y-2">
                    <div className="max-w-sm space-y-1">
                      <Label htmlFor="bulk-duplex">
                        <T>{"Homes on more than one floor"}</T>
                      </Label>
                      <Select
                        value={!spec.duplex ? "no" : spec.span === 3 ? "triplex" : "duplex"}
                        disabled={disabled}
                        onValueChange={(v) =>
                          set({ duplex: v !== "no", span: v === "triplex" ? 3 : 2 })
                        }
                      >
                        <SelectTrigger id="bulk-duplex" className="h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="no">
                            <T>{"No, one floor each"}</T>
                          </SelectItem>
                          <SelectItem value="duplex">
                            <T>{"Duplexes (each spans 2 floors)"}</T>
                          </SelectItem>
                          {spec.upperFloors > 2 && (
                            <SelectItem value="triplex">
                              <T>{"Triplexes (each spans 3 floors)"}</T>
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    {spec.duplex && (
                      <div className="max-w-sm space-y-1">
                        <Label htmlFor="bulk-upper-mode">
                          <T>
                            {spec.span === 3
                              ? "The floors above each triplex"
                              : "The floor above each duplex"}
                          </T>
                        </Label>
                        <Select
                          value={spec.upperFloorMode ?? "keep"}
                          disabled={disabled}
                          onValueChange={(v) => set({ upperFloorMode: v as UpperFloorMode })}
                        >
                          <SelectTrigger id="bulk-upper-mode" className="h-9">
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
                )}
              </Section>

              <Section
                title={t("Mezzanine")}
                hint="A half level between the ground floor and Floor 1."
                enabled={spec.mezzanine !== null}
                disabled={disabled || !spec.ground}
                onToggle={(on) => set({ mezzanine: on ? { use: "commercial", units: 2 } : null })}
              >
                {spec.mezzanine && (
                  <GroupFields
                    id="bulk-mezz"
                    group={spec.mezzanine}
                    disabled={disabled}
                    onChange={(mezzanine) => set({ mezzanine })}
                  />
                )}
              </Section>

              <Section
                title={t("Ground floor")}
                enabled={spec.ground !== null}
                disabled={disabled}
                onToggle={(on) =>
                  set({ ground: on ? homes(2) : null, mezzanine: on ? spec.mezzanine : null })
                }
              >
                {spec.ground && (
                  <GroupFields
                    id="bulk-ground"
                    group={spec.ground}
                    disabled={disabled}
                    onChange={(ground) => set({ ground })}
                  />
                )}
              </Section>

              <Section title={t("Basements")} hint="Below the ground floor (up to 5).">
                <div className="max-w-[10rem] space-y-1">
                  <Label htmlFor="bulk-basements">
                    <T>{"How many"}</T>
                  </Label>
                  <Input
                    id="bulk-basements"
                    type="number"
                    min={0}
                    max={5}
                    disabled={disabled}
                    value={spec.basements}
                    onChange={(e) => set({ basements: num(e.target.value) })}
                  />
                </div>
                {spec.basements > 0 && (
                  <GroupFields
                    id="bulk-basement"
                    group={spec.basement}
                    disabled={disabled}
                    onChange={(basement) => set({ basement })}
                  />
                )}
              </Section>
            </>
          )}

          <div className="rounded-xl bg-muted/50 p-3 text-sm" aria-live="polite">
            <p className="font-medium">
              {summary.code} · {summary.units} <T>{summary.units === 1 ? "unit" : "units"}</T>
            </p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {summary.lines.map((line) => (
                <li key={`${line.range}-${line.detail}`}>
                  <span className="text-foreground">{line.range}</span> · {line.detail}
                  {line.names && <span className="text-xs"> ({line.names}…)</span>}
                </li>
              ))}
            </ul>
          </div>

          {errors.length > 0 && (
            <ul className="list-inside list-disc text-xs text-destructive" role="alert">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={disabled}>
            <T>{"Cancel"}</T>
          </Button>
          <Button onClick={handleGenerate} disabled={disabled}>
            <T>{"Add block"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
