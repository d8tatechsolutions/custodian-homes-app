"use client";

import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Unit, UnitStatus } from "@/hooks/use-units";
import { statusLabel } from "@/lib/status-labels";

interface Props {
  /** The unit as saved (its status decides which changes are allowed). */
  unit: Unit;
  value: UnitStatus;
  onChange: (status: UnitStatus) => void;
  /** Close the editor and open "Assign tenant" for this unit. */
  onAssign?: () => void;
  /** Close the editor and open "Unassign tenant" for this unit. */
  onVacate?: () => void;
}

/**
 * Status in the unit editor. Occupancy follows the tenant in the unit, so a
 * vacant unit becomes occupied by assigning a tenant (someone without an
 * account works too) and an occupied one becomes vacant by unassigning them.
 * The list offers only the changes the server accepts.
 */
export function UnitStatusField({ unit, value, onChange, onAssign, onVacate }: Props) {
  const occupied = unit.status === "occupied";
  const options: UnitStatus[] = occupied
    ? ["occupied", "maintenance"]
    : ["available", "maintenance"];
  return (
    <div className="space-y-2">
      <Label>
        <T>{"Status"}</T>
      </Label>
      <Select value={value} onValueChange={(next) => onChange(next as UnitStatus)}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((status) => (
            <SelectItem key={status} value={status}>
              <T>{statusLabel(status) ?? ""}</T>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span>
          <T>
            {occupied
              ? "To mark it vacant, unassign the tenant."
              : "To mark it occupied, assign a tenant. Someone who doesn't use the platform can be added there."}
          </T>
        </span>
        {occupied
          ? onVacate &&
            unit.tenantId.length > 0 && (
              <Button
                type="button"
                variant="link"
                className="h-auto p-0 text-xs"
                onClick={onVacate}
              >
                <T>{"Unassign tenant"}</T>
              </Button>
            )
          : onAssign &&
            unit.status === "available" && (
              <Button
                type="button"
                variant="link"
                className="h-auto p-0 text-xs"
                onClick={onAssign}
              >
                <T>{"Assign tenant"}</T>
              </Button>
            )}
      </div>
    </div>
  );
}
