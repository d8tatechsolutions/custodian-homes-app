"use client";

import { Home, LayoutGrid, Trash2 } from "lucide-react";
import { T } from "@/components/i18n/T";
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
import type { BlockInputPayload, FloorInputPayload } from "@/hooks/use-properties";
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
  MAX_ENSUITES,
  UNIT_FEATURE_LABELS,
  UNIT_FEATURES,
  UNIT_LAYOUT_LABELS,
  type UnitLayout,
} from "@/lib/building";
import { floorUnitDetails } from "@/lib/floor-units";
import { useT } from "@/lib/i18n/client";
import { MAIN_HOUSE_NAME } from "@/lib/property-type-presets";
import { dsqUnitName } from "@/lib/unit-naming";

type Plan = NonNullable<NonNullable<FloorInputPayload["unitPlans"]>[number]>;

export interface OneHouseSetupProps {
  /** The one houses block holding the house (`mainHouseBlock`). */
  block: BlockInputPayload;
  onChange: (block: BlockInputPayload) => void;
  /** Open the full editor (blocks of floors or houses) with this house in it. */
  onUseEditor: () => void;
  /** Save the property without a house set up (units can be added later). */
  onRemove: () => void;
  disabled?: boolean;
}

/**
 * A house on its own compound (client decision 2026-12-12): one unit, "Main
 * house", with its style, storeys, bedrooms, bathrooms, kitchen, features, DSQ
 * and size. The same houses block the full editor makes, so units are created
 * exactly as there.
 */
export function OneHouseSetup({
  block,
  onChange,
  onUseEditor,
  onRemove,
  disabled,
}: OneHouseSetupProps) {
  const t = useT();
  const floor = block.floors[0];
  if (!floor) return null;
  const plan: Plan = floor.unitPlans?.[0] ?? {};
  const details = floorUnitDetails(block, floor, 0);
  const name = floor.unitNames?.[0] || MAIN_HOUSE_NAME;

  const setFloor = (patch: Partial<FloorInputPayload>) =>
    onChange({ ...block, floors: [{ ...floor, ...patch }] });
  const setPlan = (patch: Partial<Plan>) => setFloor({ unitPlans: [{ ...plan, ...patch }] });
  const count = (raw: string, max: number): number | null => {
    if (raw === "") return null;
    const n = Math.floor(Number(raw));
    return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : null;
  };

  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Home className="h-4 w-4 text-primary" aria-hidden="true" />
            <T>{"The house"}</T>
          </p>
          <p className="text-xs text-muted-foreground">
            <T>
              {
                "One house on its own compound, saved as one unit. Set it up the way it was built; you can change any of it later in Units."
              }
            </T>
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="min-w-0 space-y-1">
          <Label htmlFor="one-house-style">
            <T>{"Style"}</T>
          </Label>
          <Select
            value={floor.houseStyle ?? "bungalow"}
            disabled={disabled}
            onValueChange={(val) =>
              setFloor({
                houseStyle: val as HouseStyle,
                houseStoreys: HOUSE_STYLE_STOREYS[val as HouseStyle],
              })
            }
          >
            <SelectTrigger id="one-house-style">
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
          <Label htmlFor="one-house-storeys">
            <T>{"Storeys"}</T>
          </Label>
          <Select
            value={String(floor.houseStoreys ?? 1)}
            disabled={disabled}
            onValueChange={(val) => setFloor({ houseStoreys: Number(val) })}
          >
            <SelectTrigger id="one-house-storeys">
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
          <Label htmlFor="one-house-type">
            <T>{"Bedrooms"}</T>
          </Label>
          <Select
            value={floor.unitLayout ?? "none"}
            disabled={disabled}
            onValueChange={(val) =>
              setFloor({ unitLayout: val === "none" ? null : (val as UnitLayout) })
            }
          >
            <SelectTrigger id="one-house-type">
              <SelectValue placeholder={t("Choose")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">
                <T>{"Not said yet"}</T>
              </SelectItem>
              {HOME_LAYOUTS.map((l) => (
                <SelectItem key={l} value={l}>
                  <T>{UNIT_LAYOUT_LABELS[l] ?? ""}</T>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor="one-house-baths">
            <T>{"Common bathrooms"}</T>
          </Label>
          <Input
            id="one-house-baths"
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_ENSUITES}
            disabled={disabled}
            placeholder={String(Math.max(0, details.baths - details.ensuites))}
            value={plan.baths ?? ""}
            onChange={(e) => setPlan({ baths: count(e.target.value, MAX_ENSUITES) })}
          />
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor="one-house-ensuites">
            <T>{"En-suite bedrooms"}</T>
          </Label>
          <Input
            id="one-house-ensuites"
            type="number"
            inputMode="numeric"
            min={0}
            max={details.beds}
            disabled={disabled || details.beds === 0}
            placeholder="0"
            value={plan.ensuites ?? ""}
            onChange={(e) => setPlan({ ensuites: count(e.target.value, details.beds) })}
          />
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor="one-house-area">
            <T>{"Size (m²)"}</T>
          </Label>
          <Input
            id="one-house-area"
            type="number"
            min={0}
            disabled={disabled}
            placeholder={t("Optional")}
            value={floor.unitArea ?? ""}
            onChange={(e) =>
              setFloor({ unitArea: e.target.value === "" ? null : Number(e.target.value) })
            }
          />
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor="one-house-kitchen">
            <T>{"Kitchen"}</T>
          </Label>
          <Select
            value={plan.kitchen ?? "none"}
            disabled={disabled}
            onValueChange={(val) =>
              setPlan({ kitchen: val === "none" ? null : (val as KitchenType) })
            }
          >
            <SelectTrigger id="one-house-kitchen">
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
        <div className="col-span-2 min-w-0 space-y-1">
          <Label htmlFor="one-house-dsq">
            <T>{"Servant quarter (DSQ)"}</T>
          </Label>
          <Select
            value={floor.dsq ?? "none"}
            disabled={disabled}
            onValueChange={(val) => setFloor({ dsq: val as DsqMode })}
          >
            <SelectTrigger id="one-house-dsq">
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
      </div>

      <div className="space-y-1">
        <p className="text-sm font-medium">
          <T>{"Features"}</T>
        </p>
        <div className="flex flex-wrap gap-1.5 text-xs">
          {UNIT_FEATURES.map((feature) => {
            const on = details.features.includes(feature);
            return (
              <button
                key={feature}
                type="button"
                disabled={disabled}
                aria-pressed={on}
                onClick={() =>
                  setPlan({
                    features: on
                      ? details.features.filter((f) => f !== feature)
                      : [...details.features, feature],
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
      </div>

      <p className="text-xs text-muted-foreground">
        {floor.dsq === "separate"
          ? t("Units: {name} and {dsq}", { name, dsq: dsqUnitName(name) })
          : t("Unit: {name}", { name })}
      </p>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onUseEditor}>
          <LayoutGrid aria-hidden="true" />
          <T>{"Use the full editor (more houses or floors)"}</T>
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onRemove}>
          <Trash2 aria-hidden="true" />
          <T>{"Set up units later"}</T>
        </Button>
      </div>
    </div>
  );
}
