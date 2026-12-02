"use client";

import { measureElement, useVirtualizer } from "@tanstack/react-virtual";
import { DoorOpen, Loader2, Pencil, Trash2, UserMinus, UserPlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { TitleCell } from "@/components/common/TitleCell";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UnitReservation } from "@/components/units/UnitReservation";
import type { PropertyBlock } from "@/hooks/use-properties";
import { usePropertyTenants, useTenantMutations } from "@/hooks/use-tenants";
import { type Unit, type UnitStatus, useUnitMutations, useUnits } from "@/hooks/use-units";
import { unitKindLabel } from "@/lib/building";
import {
  DEFAULT_PROPERTY_PURPOSE,
  type PropertyPurpose,
  PURPOSE_LABELS,
  PURPOSE_UNIT_LABELS,
  UNIT_PURPOSES,
  UNIT_STATUSES,
} from "@/lib/domain-enums";
import { floorName } from "@/lib/floor-names";
import { formatKES } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { effectivePurpose, effectiveRent } from "@/lib/schemas/structure";
import { statusLabel } from "@/lib/status-labels";

interface Props {
  propertyId: string;
  /** Saved blocks, used to resolve floor/block rent overrides for display. */
  blocks: PropertyBlock[];
  /** Property-level monthly rent — the fallback effective rent. */
  baseRent: number;
  /** Property-level purpose — the fallback effective purpose. */
  propertyPurpose?: PropertyPurpose;
  /** Change this to force the list to refetch (e.g. after a structure save). */
  refreshKey?: number;
  canManage?: boolean;
  /** Called after a unit is edited or deleted, so callers can refresh counts. */
  onChanged?: () => void;
}

const STATUS_VARIANT: Record<UnitStatus, "default" | "secondary" | "outline"> = {
  available: "outline",
  occupied: "default",
  maintenance: "secondary",
};

interface EditForm {
  name: string;
  status: UnitStatus;
  purpose: string;
  rent: string;
  beds: string;
  baths: string;
  area: string;
}

const asField = (value: number | null | undefined): string =>
  value === null || value === undefined ? "" : String(value);

const asNumberOrUndefined = (value: string): number | undefined =>
  value.trim() === "" ? undefined : Number(value);

/**
 * Property-scoped units table for the structure page. Every unit of the
 * property is listed (paging through the API) with its details and per-row
 * edit/delete actions. Deleting an occupied unit is disabled — the API rejects
 * it too.
 */
export function PropertyUnitsTable({
  propertyId,
  blocks,
  baseRent,
  propertyPurpose = DEFAULT_PROPERTY_PURPOSE,
  refreshKey = 0,
  canManage = true,
  onChanged,
}: Props) {
  const t = useT();
  const { units, loading, error, refetch } = useUnits({ propertyId }, { fetchAll: true });
  const { updateUnit, deleteUnit, pending } = useUnitMutations();
  const { unassignedTenants, loading: tenantsLoading } = usePropertyTenants(propertyId, {
    // The tenant picker is only used by the unit actions.
    enabled: canManage,
  });
  const { assignUnit, pending: assignPending, vacateUnit } = useTenantMutations();
  const [editing, setEditing] = useState<Unit | null>(null);
  const [assigningUnit, setAssigningUnit] = useState<Unit | null>(null);
  const [vacatingUnit, setVacatingUnit] = useState<Unit | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [form, setForm] = useState<EditForm>({
    name: "",
    status: "available",
    purpose: "inherit",
    rent: "",
    beds: "",
    baths: "",
    area: "",
  });

  // Refetch when the parent bumps refreshKey. The initial render is skipped —
  // the hook already fetches on mount.
  // `refetch` changes identity between renders, so keep it in a ref: depending
  // on it directly re-ran this effect and loaded every unit twice.
  const firstRun = useRef(true);
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;
  useEffect(() => {
    void refreshKey;
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    refetchRef.current();
  }, [refreshKey]);

  // Window the table body so large portfolios (up to ~2,000 units) only
  // mount the visible rows. Rows are measured dynamically.
  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: units.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 56,
    overscan: 10,
    measureElement,
  });
  const virtualItems = rowVirtualizer.getVirtualItems();
  const firstVirtualItem = virtualItems[0];
  const lastVirtualItem = virtualItems.at(-1);

  const blockById = useMemo(() => {
    const map = new Map<string, PropertyBlock>();
    for (const block of blocks) map.set(block._id, block);
    return map;
  }, [blocks]);

  const effectiveFor = (unit: Unit): number => {
    const block = blockById.get(unit.blockId);
    const floor = block?.floors.find((f) => f._id === unit.floorId);
    return effectiveRent(
      unit.rent,
      floor?.rentOverride ?? null,
      block?.rentOverride ?? null,
      baseRent,
    );
  };

  const effectivePurposeFor = (unit: Unit): PropertyPurpose => {
    const block = blockById.get(unit.blockId);
    const floor = block?.floors.find((f) => f._id === unit.floorId);
    return effectivePurpose(unit.purpose, floor?.purpose, block?.purpose, propertyPurpose);
  };

  const openEdit = (unit: Unit) => {
    setEditing(unit);
    setForm({
      name: unit.name,
      status: unit.status,
      purpose: unit.purpose ?? "inherit",
      rent: asField(unit.rent),
      beds: asField(unit.beds),
      baths: asField(unit.baths),
      area: asField(unit.area),
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    try {
      await updateUnit(editing._id, {
        name: form.name.trim() || editing.name,
        status: form.status,
        purpose: form.purpose === "inherit" ? null : (form.purpose as PropertyPurpose),
        rent: form.rent === "" ? null : Number(form.rent),
        beds: asNumberOrUndefined(form.beds),
        baths: asNumberOrUndefined(form.baths),
        area: asNumberOrUndefined(form.area),
      });
      toast.success(t("Unit updated"));
      setEditing(null);
      refetch();
      onChanged?.();
    } catch (err) {
      toast.error(t("Could not update unit"), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const remove = async (unit: Unit) => {
    try {
      await deleteUnit(unit._id);
      toast.success(t("Unit deleted"));
      refetch();
      onChanged?.();
    } catch (err) {
      toast.error(t("Could not delete unit"), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const assign = async () => {
    if (!assigningUnit || !selectedTenantId) return;
    try {
      await assignUnit(selectedTenantId, assigningUnit._id);
      toast.success(t("Tenant assigned"), {
        description: `${assigningUnit.name} is now assigned.`,
      });
      setAssigningUnit(null);
      setSelectedTenantId("");
      refetch();
      onChanged?.();
    } catch (err) {
      toast.error(t("Could not assign tenant"), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const vacate = async () => {
    const occupantId = vacatingUnit?.tenantId[0];
    if (!occupantId) return;
    try {
      await vacateUnit(occupantId);
      toast.success(t("Tenant unassigned"), {
        description: `${vacatingUnit.name} is now vacant.`,
      });
      setVacatingUnit(null);
      refetch();
      onChanged?.();
    } catch (err) {
      toast.error(t("Could not unassign tenant"), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const seat = (value: number): string | number => (value > 0 ? value : "—");
  const colSpan = canManage ? 8 : 7;

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <div ref={parentRef} className="max-h-[600px] overflow-auto">
          <Table className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card">
            <TableHeader>
              <TableRow>
                <TableHead>
                  <T>{"Unit"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Block"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Floor"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Status"}</T>
                </TableHead>
                <TableHead className="text-right">
                  <T>{"Beds"}</T>
                </TableHead>
                <TableHead className="text-right">
                  <T>{"Baths"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Rent"}</T>
                </TableHead>
                {canManage && (
                  <TableHead className="text-right">
                    <T>{"Actions"}</T>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={colSpan} className="py-8 text-center text-muted-foreground">
                    <T>{"Loading units…"}</T>
                  </TableCell>
                </TableRow>
              ) : error ? (
                <TableRow>
                  <TableCell colSpan={colSpan} className="py-8 text-center text-destructive">
                    {error}
                  </TableCell>
                </TableRow>
              ) : units.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={colSpan} className="py-8 text-center text-muted-foreground">
                    <DoorOpen className="mx-auto mb-2 h-6 w-6 opacity-50" />
                    <T>{"No units yet. Add blocks and floors above to create units."}</T>
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {firstVirtualItem && (
                    <tr aria-hidden>
                      <td
                        colSpan={colSpan}
                        style={{ height: firstVirtualItem.start, padding: 0, border: 0 }}
                      />
                    </tr>
                  )}
                  {virtualItems.map((virtualRow) => {
                    const unit = units[virtualRow.index];
                    return (
                      <TableRow
                        key={virtualRow.key}
                        ref={rowVirtualizer.measureElement}
                        data-index={virtualRow.index}
                      >
                        <TableCell className="font-medium">
                          <TitleCell
                            detail={{
                              title: unit.name,
                              subtitle: effectivePurposeFor(unit),
                              fields: [
                                { label: "Block", value: unit.blockName },
                                {
                                  label: "Floor",
                                  value: floorName(unit.floorLevel, unit.floorLabel),
                                },
                                { label: "Status", value: statusLabel(unit.status) },
                                { label: "Bedrooms", value: seat(unit.beds) },
                                { label: "Bathrooms", value: seat(unit.baths) },
                                { label: "Rent", value: formatKES(effectiveFor(unit)) },
                              ],
                            }}
                          >
                            {unit.name}
                          </TitleCell>
                          <div className="mt-0.5">
                            <Badge
                              variant="outline"
                              className="text-[10px] font-normal px-1 py-0 text-muted-foreground"
                            >
                              <T>{PURPOSE_UNIT_LABELS[effectivePurposeFor(unit)] ?? ""}</T>
                            </Badge>
                            {unitKindLabel(unit) && (
                              <span className="ml-1 text-[11px] text-muted-foreground">
                                {unitKindLabel(unit, t)}
                              </span>
                            )}
                            <UnitReservation
                              unitId={unit._id}
                              reservedUntil={unit.reservedUntil}
                              onChange={refetch}
                            />
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {unit.blockName}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          <T>{floorName(unit.floorLevel, unit.floorLabel) ?? ""}</T>
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATUS_VARIANT[unit.status]}>
                            <T>{statusLabel(unit.status) ?? ""}</T>
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{seat(unit.beds)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {seat(unit.baths)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {formatKES(effectiveFor(unit))}
                        </TableCell>
                        {canManage && (
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              {unit.status === "available" && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Assign tenant to ${unit.name}`}
                                  onClick={() => {
                                    setSelectedTenantId("");
                                    setAssigningUnit(unit);
                                  }}
                                >
                                  <UserPlus className="h-4 w-4" />
                                </Button>
                              )}
                              {unit.tenantId.length > 0 && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Unassign tenant from ${unit.name}`}
                                  onClick={() => setVacatingUnit(unit)}
                                >
                                  <UserMinus className="h-4 w-4" />
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Edit ${unit.name}`}
                                onClick={() => openEdit(unit)}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Delete ${unit.name}`}
                                disabled={unit.status === "occupied"}
                                onClick={() => remove(unit)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                  {lastVirtualItem && (
                    <tr aria-hidden>
                      <td
                        colSpan={colSpan}
                        style={{
                          height: rowVirtualizer.getTotalSize() - lastVirtualItem.end,
                          padding: 0,
                          border: 0,
                        }}
                      />
                    </tr>
                  )}
                </>
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Edit unit"}</T>
              {editing ? ` ${editing.name}` : ""}
            </DialogTitle>
            <DialogDescription>
              <T>{"Update the unit name, rent override, size or status."}</T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="prop-unit-name">
                <T>{"Unit name"}</T>
              </Label>
              <Input
                id="prop-unit-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label htmlFor="prop-unit-beds">
                  <T>{"Bedrooms"}</T>
                </Label>
                <Input
                  id="prop-unit-beds"
                  type="number"
                  min={0}
                  value={form.beds}
                  onChange={(e) => setForm((f) => ({ ...f, beds: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="prop-unit-baths">
                  <T>{"Bathrooms"}</T>
                </Label>
                <Input
                  id="prop-unit-baths"
                  type="number"
                  min={0}
                  value={form.baths}
                  onChange={(e) => setForm((f) => ({ ...f, baths: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="prop-unit-area">
                  <T>{"Area (m²)"}</T>
                </Label>
                <Input
                  id="prop-unit-area"
                  type="number"
                  min={0}
                  value={form.area}
                  onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="prop-unit-rent">
                <T>{"Rent override (blank = inherit)"}</T>
              </Label>
              <Input
                id="prop-unit-rent"
                type="number"
                min={0}
                value={form.rent}
                onChange={(e) => setForm((f) => ({ ...f, rent: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>
                <T>{"Purpose"}</T>
              </Label>
              <Select
                value={form.purpose}
                onValueChange={(v) => setForm((f) => ({ ...f, purpose: v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("Inherit")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="inherit">
                    <T>{"Inherit"}</T>
                  </SelectItem>
                  {UNIT_PURPOSES.map((p) => (
                    <SelectItem key={p} value={p}>
                      <T>{PURPOSE_LABELS[p] ?? ""}</T>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>
                <T>{"Status"}</T>
              </Label>
              <Select
                value={form.status}
                onValueChange={(v) => setForm((f) => ({ ...f, status: v as UnitStatus }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNIT_STATUSES.map((s) => (
                    <SelectItem key={s} value={s} className="">
                      <T>{statusLabel(s) ?? ""}</T>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={pending}>
              <T>{"Cancel"}</T>
            </Button>
            <Button onClick={saveEdit} disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <T>{"Save"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={assigningUnit !== null}
        onOpenChange={(o) => {
          if (!o && !assignPending) {
            setAssigningUnit(null);
            setSelectedTenantId("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Assign tenant"}</T>
              {assigningUnit ? ` to ${assigningUnit.name}` : ""}
            </DialogTitle>
            <DialogDescription>
              <T>{"Move an unassigned active tenant at this property into this vacant unit."}</T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>
              <T>{"Tenant"}</T>
            </Label>
            {tenantsLoading ? (
              <p className="text-sm text-muted-foreground">
                <T>{"Loading tenants…"}</T>
              </p>
            ) : unassignedTenants.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <T>{"No unassigned active tenants at this property. Add a tenant first."}</T>
              </p>
            ) : (
              <Select value={selectedTenantId} onValueChange={setSelectedTenantId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("Select a tenant")} />
                </SelectTrigger>
                <SelectContent>
                  {unassignedTenants.map((t) => (
                    <SelectItem key={t._id} value={t._id}>
                      {t.name} · {t.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAssigningUnit(null);
                setSelectedTenantId("");
              }}
              disabled={assignPending}
            >
              <T>{"Cancel"}</T>
            </Button>
            <Button onClick={assign} disabled={!selectedTenantId || assignPending}>
              {assignPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <T>{"Assign tenant"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={vacatingUnit !== null}
        onOpenChange={(o) => {
          if (!o && !assignPending) setVacatingUnit(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Unassign tenant"}</T>
              {vacatingUnit ? ` from ${vacatingUnit.name}` : ""}?
            </DialogTitle>
            <DialogDescription>
              <T>
                {
                  "This frees the unit. The tenant keeps their account but no longer occupies this unit."
                }
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setVacatingUnit(null)}
              disabled={assignPending}
            >
              <T>{"Cancel"}</T>
            </Button>
            <Button onClick={vacate} disabled={assignPending}>
              {assignPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <T>{"Unassign tenant"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
