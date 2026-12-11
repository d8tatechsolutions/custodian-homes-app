"use client";

import { Plus, Trash2 } from "lucide-react";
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
import type { LayoutRent } from "@/hooks/use-properties";
import { HOME_LAYOUTS, UNIT_LAYOUT_LABELS, type UnitLayout } from "@/lib/building";
import { useT } from "@/lib/i18n/client";

interface Props {
  rows: LayoutRent[];
  onChange: (rows: LayoutRent[]) => void;
  /** The property's currency code, shown as the placeholder. */
  currency: string;
  disabled?: boolean;
}

/**
 * Rent for each type of home (client sketch review, 2026-12-11): a 2 bedroom
 * can cost more than a 1 bedroom in the same building. A unit's own, floor or
 * block rent still comes first; the property's rent is the last fallback.
 */
export function LayoutRentsEditor({ rows, onChange, currency, disabled = false }: Props) {
  const t = useT();
  const used = new Set(rows.map((row) => row.layout));
  const free = HOME_LAYOUTS.filter((layout) => !used.has(layout));

  const update = (index: number, patch: Partial<LayoutRent>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <div className="min-w-0">
        <Label>
          <T>{"Rent by type of home"}</T>
        </Label>
        <p className="text-xs text-muted-foreground">
          <T>
            {
              "Optional. Homes of a type take this rent unless the home, its floor or its block has its own."
            }
          </T>
        </p>
      </div>
      {rows.map((row, index) => (
        <div key={row.layout} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <div className="min-w-0 space-y-1">
            <Label htmlFor={`layout-rent-type-${index}`} className="text-xs">
              <T>{"Type"}</T>
            </Label>
            <Select
              value={row.layout}
              disabled={disabled}
              onValueChange={(value) => update(index, { layout: value as UnitLayout })}
            >
              <SelectTrigger id={`layout-rent-type-${index}`} className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[row.layout, ...free].map((layout) => (
                  <SelectItem key={layout} value={layout}>
                    <T>{UNIT_LAYOUT_LABELS[layout] ?? ""}</T>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1">
            <Label htmlFor={`layout-rent-amount-${index}`} className="text-xs">
              <T>{"Rent a month"}</T>
            </Label>
            <Input
              id={`layout-rent-amount-${index}`}
              type="number"
              min={0}
              disabled={disabled}
              placeholder={currency}
              value={Number.isFinite(row.rent) ? row.rent : ""}
              onChange={(e) => update(index, { rent: Number(e.target.value) || 0 })}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Remove")}
            disabled={disabled}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || free.length === 0}
        onClick={() => onChange([...rows, { layout: free[0], rent: 0 }])}
      >
        <Plus className="h-3.5 w-3.5" /> <T>{"Add a type"}</T>
      </Button>
    </div>
  );
}
