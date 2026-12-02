"use client";

import { measureElement, useVirtualizer } from "@tanstack/react-virtual";
import {
  CheckCircle2,
  DoorOpen,
  ExternalLink,
  Globe,
  Loader2,
  Pencil,
  Trash2,
  UserMinus,
  UserPlus,
  Wrench,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { TitleCell } from "@/components/common/TitleCell";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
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
import type { DashNavItem } from "@/config/dashboardNav";
import { useProperties } from "@/hooks/use-properties";
import { usePropertyTenants, useTenantMutations } from "@/hooks/use-tenants";
import { type Unit, type UnitStatus, useUnitMutations, useUnits } from "@/hooks/use-units";
import {
  UNIT_LAYOUT_DEFAULTS,
  UNIT_LAYOUT_LABELS,
  UNIT_LAYOUTS,
  type UnitLayout,
  unitKindLabel,
} from "@/lib/building";
import {
  DEFAULT_PROPERTY_PURPOSE,
  type PropertyPurpose,
  PURPOSE_LABELS,
  PURPOSE_UNIT_LABELS,
  UNIT_PURPOSES,
  UNIT_STATUSES,
} from "@/lib/domain-enums";
import { floorName } from "@/lib/floor-names";
import { useT } from "@/lib/i18n/client";
import { effectivePurpose, effectiveRent } from "@/lib/schemas/structure";
import { matchesQuery } from "@/lib/search";
import { statusLabel } from "@/lib/status-labels";

interface Props {
  nav: DashNavItem[];
  roleName: string;
  canManage?: boolean;
}

const STATUS_VARIANT: Record<UnitStatus, "default" | "secondary" | "outline"> = {
  available: "outline",
  occupied: "default",
  maintenance: "secondary",
};

/** The unit's marketplace listing, as this view reads it. */
interface UnitListingView {
  _id: string;
  state: string;
  headline: string;
  askingRent: number;
}
export function UnitsView({ nav, roleName, canManage = true }: Props) {
  const t = useT();
  const [statusFilter, setStatusFilter] = useState<"all" | UnitStatus>("all");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Unit | null>(null);
  const [assigningUnit, setAssigningUnit] = useState<Unit | null>(null);
  const [vacatingUnit, setVacatingUnit] = useState<Unit | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState("");

  const { units, loading, refetch } = useUnits(undefined, { fetchAll: true });
  const { properties } = useProperties();
  const { updateUnit, deleteUnit, pending } = useUnitMutations();
  const { unassignedTenants, loading: tenantsLoading } = usePropertyTenants(
    assigningUnit?.propertyId,
    { enabled: assigningUnit !== null },
  );
  const { assignUnit, vacateUnit, pending: assignPending } = useTenantMutations();

  const [listingUnit, setListingUnit] = useState<Unit | null>(null);
  const [unitListing, setUnitListing] = useState<UnitListingView | null>(null);
  const [listingLoading, setListingLoading] = useState(false);
  const [listingHeadline, setListingHeadline] = useState("");
  const [listingRent, setListingRent] = useState("");

  const [form, setForm] = useState({
    name: "",
    status: "available" as UnitStatus,
    purpose: "inherit" as PropertyPurpose | "inherit",
    rent: "",
    layout: "none" as UnitLayout | "none",
    beds: "",
    baths: "",
    area: "",
  });

  const propertyById = useMemo(
    () => Object.fromEntries(properties.map((p) => [p._id, p])),
    [properties],
  );

  const filtered = useMemo(
    () =>
      units.filter(
        (u) =>
          (statusFilter === "all" || u.status === statusFilter) &&
          matchesQuery(query, u.name, propertyById[u.propertyId]?.title, u.blockName, u.floorLabel),
      ),
    [units, statusFilter, query, propertyById],
  );

  const statusCounts = useMemo(
    () => ({
      all: units.length,
      occupied: units.filter((u) => u.status === "occupied").length,
      available: units.filter((u) => u.status === "available").length,
      maintenance: units.filter((u) => u.status === "maintenance").length,
    }),
    [units],
  );

  // Window the table body so large portfolios (up to ~2,500 units) only
  // mount the visible rows. Rows are measured dynamically because the purpose
  // badge makes their height variable.
  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 60,
    overscan: 10,
    measureElement,
  });
  const virtualItems = rowVirtualizer.getVirtualItems();
  const firstVirtualItem = virtualItems[0];
  const lastVirtualItem = virtualItems.at(-1);

  const openEdit = (unit: Unit) => {
    setEditing(unit);
    setForm({
      name: unit.name,
      status: unit.status,
      purpose: unit.purpose ?? "inherit",
      rent: unit.rent === null || unit.rent === undefined ? "" : String(unit.rent),
      layout: unit.layout ?? "none",
      beds: String(unit.beds ?? 0),
      baths: String(unit.baths ?? 0),
      area: unit.area ? String(unit.area) : "",
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    try {
      await updateUnit(editing._id, {
        name: form.name.trim() || editing.name,
        status: form.status,
        purpose: form.purpose === "inherit" ? null : form.purpose,
        rent: form.rent === "" ? null : Number(form.rent),
        layout: form.layout === "none" ? null : form.layout,
        beds: Number(form.beds) || 0,
        baths: Number(form.baths) || 0,
        area: Number(form.area) || 0,
      });
      toast.success(t("Unit updated"));
      setEditing(null);
      refetch();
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
    } catch (err) {
      toast.error(t("Could not unassign tenant"), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const baseRent = (unit: Unit): number => {
    const property = propertyById[unit.propertyId];
    return effectiveRent(unit.rent, null, null, property?.price ?? 0);
  };

  const unitPurpose = (unit: Unit): PropertyPurpose => {
    const property = propertyById[unit.propertyId];
    const block = property?.blocks?.find((candidate) => candidate._id === unit.blockId);
    const floor = block?.floors.find((candidate) => candidate._id === unit.floorId);
    return effectivePurpose(
      unit.purpose,
      floor?.purpose,
      block?.purpose,
      property?.purpose ?? DEFAULT_PROPERTY_PURPOSE,
    );
  };

  const openListingModal = async (unit: Unit) => {
    setListingUnit(unit);
    setListingLoading(true);
    const prop = propertyById[unit.propertyId];
    setListingHeadline(`${prop?.title || "Property"} - Unit ${unit.name}`);
    setListingRent(String(baseRent(unit)));
    try {
      const res = await fetch(`/api/v1/listings?unitId=${unit._id}`);
      if (res.ok) {
        const json = await res.json();
        setUnitListing(json.data?.[0] || null);
      } else {
        setUnitListing(null);
      }
    } catch {
      setUnitListing(null);
    } finally {
      setListingLoading(false);
    }
  };

  const createListingDraft = async () => {
    if (!listingUnit) return;
    try {
      const rent = Number(listingRent);
      if (!rent || rent <= 0) {
        toast.error(t("Please provide a valid asking rent"));
        return;
      }
      const res = await fetch("/api/v1/listings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: listingUnit.propertyId,
          blockId: listingUnit.blockId,
          unitId: listingUnit._id,
          headline: listingHeadline.trim(),
          askingRent: rent,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to create listing");
      }
      const data = await res.json();
      setUnitListing(data.listing);
      toast.success(t("Draft listing created"));
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not create listing");
    }
  };

  const updateListingAction = async (action: "publish" | "pause" | "withdraw") => {
    if (!unitListing) return;
    try {
      const res = await fetch(`/api/v1/listings/${unitListing._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.details?.join?.(", ") || err.error || `Failed to ${action} listing`);
      }
      const data = await res.json();
      setUnitListing(data.listing);
      toast.success(`Listing updated to ${data.listing.state}`);
    } catch (err) {
      toast.error(
        err instanceof Error && err.message ? err.message : `Could not ${action} listing`,
      );
    }
  };

  return (
    <DashboardShell
      roleName={roleName}
      nav={nav}
      title={t("Units")}
      subtitle="Every unit across your blocks and floors."
    >
      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <StatCard label="Total units" value={loading ? "…" : statusCounts.all} icon={DoorOpen} />
        <StatCard
          label="Occupied"
          value={loading ? "…" : statusCounts.occupied}
          icon={CheckCircle2}
        />
        <StatCard label="Vacant" value={loading ? "…" : statusCounts.available} icon={DoorOpen} />
        <StatCard
          label="Maintenance"
          value={loading ? "…" : statusCounts.maintenance}
          icon={Wrench}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as "all" | UnitStatus)}
          >
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                <T>{"All statuses"}</T>
              </SelectItem>
              {UNIT_STATUSES.map((s) => (
                <SelectItem key={s} value={s} className="">
                  <T>{statusLabel(s) ?? ""}</T>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={t("Search units…")}
            className="min-w-0 flex-1 sm:w-56 sm:flex-none"
          />
          <span className="text-sm text-muted-foreground">
            {filtered.length} <T>{"units"}</T>
          </span>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <div ref={parentRef} className="max-h-[600px] overflow-auto">
          <Table className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card">
            <TableHeader>
              <TableRow>
                <TableHead>
                  <T>{"Unit"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Property"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Block"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Floor"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Rent"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Status"}</T>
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
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    <T>{"Loading units…"}</T>
                  </TableCell>
                </TableRow>
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    <DoorOpen className="mx-auto mb-2 h-6 w-6 opacity-50" />
                    <T>{"No units found."}</T>
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {firstVirtualItem && (
                    <tr aria-hidden>
                      <td
                        colSpan={7}
                        style={{ height: firstVirtualItem.start, padding: 0, border: 0 }}
                      />
                    </tr>
                  )}
                  {virtualItems.map((virtualRow) => {
                    const unit = filtered[virtualRow.index];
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
                              subtitle: propertyById[unit.propertyId]?.title,
                              fields: [
                                { label: "Purpose", value: unitPurpose(unit) },
                                { label: "Block", value: unit.blockName },
                                {
                                  label: "Floor",
                                  value: floorName(unit.floorLevel, unit.floorLabel),
                                },
                                { label: "Rent", value: `KES ${baseRent(unit).toLocaleString()}` },
                                { label: "Status", value: unit.status },
                              ],
                            }}
                          >
                            {unit.name}
                          </TitleCell>
                          <Badge
                            variant="outline"
                            className="mt-1 text-[10px] font-normal text-muted-foreground"
                          >
                            <T>{PURPOSE_UNIT_LABELS[unitPurpose(unit)] ?? ""}</T>
                          </Badge>
                          {unitKindLabel(unit) && (
                            <span className="mt-1 block text-[11px] text-muted-foreground">
                              {unitKindLabel(unit, t)}
                            </span>
                          )}
                          <UnitReservation
                            unitId={unit._id}
                            reservedUntil={unit.reservedUntil}
                            onChange={refetch}
                          />
                        </TableCell>
                        <TableCell className="min-w-[10rem] text-muted-foreground">
                          {propertyById[unit.propertyId]?.title ?? "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {unit.blockName}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          <T>{floorName(unit.floorLevel, unit.floorLabel) ?? ""}</T>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <T>{"KES"}</T> {baseRent(unit).toLocaleString()}
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATUS_VARIANT[unit.status]}>
                            <T>{statusLabel(unit.status) ?? ""}</T>
                          </Badge>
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
                                aria-label={`Marketplace listing for ${unit.name}`}
                                title={t("Marketplace Listing")}
                                onClick={() => openListingModal(unit)}
                              >
                                <Globe className="h-4 w-4" />
                              </Button>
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
                        colSpan={7}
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
            </DialogTitle>
            <DialogDescription>
              <T>{"Update the unit name, rent override or status."}</T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="unit-name">
                <T>{"Unit name"}</T>
              </Label>
              <Input
                id="unit-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="unit-rent">
                <T>{"Rent override (blank = inherit)"}</T>
              </Label>
              <Input
                id="unit-rent"
                type="number"
                min={0}
                value={form.rent}
                onChange={(e) => setForm((f) => ({ ...f, rent: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>
                <T>{"Use"}</T>
              </Label>
              <Select
                value={form.purpose}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    purpose: value as PropertyPurpose | "inherit",
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("Same as its floor")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="inherit">
                    <T>{"Same as its floor"}</T>
                  </SelectItem>
                  {UNIT_PURPOSES.map((purpose) => (
                    <SelectItem key={purpose} value={purpose}>
                      <T>{PURPOSE_LABELS[purpose] ?? ""}</T>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="unit-layout">
                <T>{"Type"}</T>
              </Label>
              <Select
                value={form.layout}
                onValueChange={(value) => {
                  const layout = value as UnitLayout | "none";
                  // Choosing a type fills beds and baths; they stay editable.
                  setForm((current) => ({
                    ...current,
                    layout,
                    ...(layout === "none"
                      ? {}
                      : {
                          beds: String(UNIT_LAYOUT_DEFAULTS[layout].beds),
                          baths: String(UNIT_LAYOUT_DEFAULTS[layout].baths),
                        }),
                  }));
                }}
              >
                <SelectTrigger id="unit-layout">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">
                    <T>{"Not a home (shop, office, store)"}</T>
                  </SelectItem>
                  {UNIT_LAYOUTS.map((layout) => (
                    <SelectItem key={layout} value={layout}>
                      <T>{UNIT_LAYOUT_LABELS[layout] ?? ""}</T>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label htmlFor="unit-beds">
                  <T>{"Bedrooms"}</T>
                </Label>
                <Input
                  id="unit-beds"
                  type="number"
                  min={0}
                  value={form.beds}
                  onChange={(e) => setForm((f) => ({ ...f, beds: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="unit-baths">
                  <T>{"Bathrooms"}</T>
                </Label>
                <Input
                  id="unit-baths"
                  type="number"
                  min={0}
                  value={form.baths}
                  onChange={(e) => setForm((f) => ({ ...f, baths: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="unit-area">
                  <T>{"Size (m²)"}</T>
                </Label>
                <Input
                  id="unit-area"
                  type="number"
                  min={0}
                  value={form.area}
                  onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))}
                />
              </div>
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
      <Dialog
        open={listingUnit !== null}
        onOpenChange={(o) => {
          if (!o) {
            setListingUnit(null);
            setUnitListing(null);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              <T>{"Marketplace Listing — Unit"}</T> {listingUnit?.name}
            </DialogTitle>
            <DialogDescription>
              <T>{"Publish this unit on the marketplace and set how it is offered."}</T>
            </DialogDescription>
          </DialogHeader>

          {listingLoading ? (
            <div className="py-8 text-center text-muted-foreground">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
              <p className="mt-2 text-xs">
                <T>{"Loading listing status..."}</T>
              </p>
            </div>
          ) : unitListing ? (
            <div className="space-y-4 py-2">
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">
                      <T>{"Status"}</T>
                    </p>
                    <Badge
                      className="mt-1 capitalize"
                      variant={
                        unitListing.state === "active"
                          ? "default"
                          : unitListing.state === "let"
                            ? "secondary"
                            : "outline"
                      }
                    >
                      {unitListing.state}
                    </Badge>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">
                      <T>{"Asking Rent"}</T>
                    </p>
                    <p className="font-semibold text-foreground">
                      <T>{"KES"}</T> {Number(unitListing.askingRent).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="mt-4 border-t border-border pt-3">
                  <p className="text-xs text-muted-foreground">
                    <T>{"Headline"}</T>
                  </p>
                  <p className="text-sm font-medium text-foreground">{unitListing.headline}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                {unitListing.state === "draft" && (
                  <Button size="sm" onClick={() => updateListingAction("publish")}>
                    <T>{"Publish Listing"}</T>
                  </Button>
                )}

                {unitListing.state === "active" && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateListingAction("pause")}
                    >
                      <T>{"Pause Listing"}</T>
                    </Button>
                    <Button size="sm" variant="secondary" asChild>
                      <a
                        href={`/marketplace/${unitListing._id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <T>{"View Live"}</T>
                      </a>
                    </Button>
                  </>
                )}

                {unitListing.state === "paused" && (
                  <Button size="sm" onClick={() => updateListingAction("publish")}>
                    <T>{"Resume Listing"}</T>
                  </Button>
                )}

                {unitListing.state !== "withdrawn" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => updateListingAction("withdraw")}
                  >
                    <T>{"Withdraw"}</T>
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              <p className="text-sm text-muted-foreground">
                <T>
                  {"No active or draft listing exists for this unit. Create a draft offer below:"}
                </T>
              </p>

              <div className="space-y-1">
                <Label htmlFor="listing-headline">
                  <T>{"Headline"}</T>
                </Label>
                <Input
                  id="listing-headline"
                  value={listingHeadline}
                  onChange={(e) => setListingHeadline(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="listing-rent">
                  <T>{"Asking Rent (KES)"}</T>
                </Label>
                <Input
                  id="listing-rent"
                  type="number"
                  value={listingRent}
                  onChange={(e) => setListingRent(e.target.value)}
                />
              </div>

              <DialogFooter className="pt-2">
                <Button variant="outline" onClick={() => setListingUnit(null)}>
                  <T>{"Cancel"}</T>
                </Button>
                <Button onClick={createListingDraft}>
                  <T>{"Create Draft Listing"}</T>
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </DashboardShell>
  );
}
