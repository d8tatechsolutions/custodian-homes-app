"use client";

import {
  ArrowLeft,
  Building2,
  DoorOpen,
  Layers,
  Loader2,
  Pencil,
  Save,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { CurrencyScope } from "@/components/money/currency-scope";
import { BillingSettingsDialog } from "@/components/property/BillingSettingsDialog";
import { PropertyStatusControl } from "@/components/property/PropertyStatusControl";
import {
  PropertyStructureEditor,
  PropertyStructurePreview,
  summarizeStructure,
  validateBlocks,
} from "@/components/property/PropertyStructureEditor";
import { PropertyUnitsTable } from "@/components/property/PropertyUnitsTable";
import { WaterReadingsDialog } from "@/components/property/WaterReadingsDialog";
import { StatCard } from "@/components/StatCard";
import { ServiceFeesManager } from "@/components/service-fees/ServiceFeesManager";
import { Button } from "@/components/ui/button";
import type { DashNavItem } from "@/config/dashboardNav";
import { useAuth } from "@/hooks/use-auth";
import {
  type BlockInputPayload,
  type Property,
  toBlockPayloads,
  usePropertyMutations,
} from "@/hooks/use-properties";
import { usePropertyTypes } from "@/hooks/use-property-types";
import { formatMoney } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import { presetBlock, typePreset } from "@/lib/property-type-presets";
import { propertyTypeSetup } from "@/lib/property-types";
import { isUserFacingError } from "@/lib/public-error";

interface Props {
  propertyId: string;
  nav: DashNavItem[];
  roleName: string;
  /** Dashboard path to return to (e.g. `/dashboard/admin/portfolio`). */
  backHref: string;
}

/** Live unit counts by status, from `GET /api/v1/properties/[id]/unit-counts`. */
interface UnitCounts {
  total: number;
  occupied: number;
  vacant: number;
  maintenance: number;
}

/** Same colours as the status badges on property cards (`PropertyCard`). */
const OCCUPANCY_LEGEND: {
  key: "occupied" | "vacant" | "maintenance";
  label: string;
  dot: string;
}[] = [
  { key: "occupied", label: "Occupied", dot: "bg-muted-foreground" },
  { key: "vacant", label: "Vacant", dot: "bg-success" },
  { key: "maintenance", label: "Under maintenance", dot: "bg-warning" },
];

/**
 * Dedicated manager view for editing a property's block/floor structure. Units
 * are reconciled server-side: new floors create units, removed floors/blocks
 * (and shrunk floors) only drop *vacant* units, and occupied units block
 * destructive edits.
 */
export function PropertyStructureView({ propertyId, nav, roleName, backHref }: Props) {
  const t = useT();
  const { updateStructure, pending } = usePropertyMutations();
  const [property, setProperty] = useState<Property | null>(null);
  const [blocks, setBlocks] = useState<BlockInputPayload[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [counts, setCounts] = useState<UnitCounts | null>(null);
  const [editing, setEditing] = useState(false);
  const [unitsRefreshKey, setUnitsRefreshKey] = useState(0);
  const { user } = useAuth();
  // The property type's preset for new blocks and Bulk generate (decision 2026-12-12).
  const { types } = usePropertyTypes();
  const preset = useMemo(() => {
    const key = property?.type;
    if (!key) return null;
    const stored = types.find((option) => option.key === key)?.setup;
    return typePreset(key, propertyTypeSetup(key, stored));
  }, [property?.type, types]);
  const newBlock = useCallback((index: number) => presetBlock(preset, index), [preset]);
  const [billingOpen, setBillingOpen] = useState(false);
  const [waterOpen, setWaterOpen] = useState(false);
  // Caretakers and agents only see what their privileges allow; the server checks again.
  // "Edit property" covers status and structure; "Manage units" covers fees and unit actions.
  const caretakerPrivileges = user?.role === "caretaker" ? (user.privileges ?? []) : null;
  const canEditProperty = !caretakerPrivileges || caretakerPrivileges.includes("edit_property");
  const canManageUnits = !caretakerPrivileges || caretakerPrivileges.includes("manage_units");
  // INV-7: meter readings are entered by whoever manages invoices here.
  const canEnterWater =
    (user?.role === "admin" ||
      user?.role === "system-admin" ||
      user?.role === "custodian" ||
      user?.role === "caretaker") &&
    (!caretakerPrivileges || caretakerPrivileges.includes("manage_invoices"));

  const loadCounts = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/properties/${propertyId}/unit-counts`);
      if (!res.ok) return;
      const json = await res.json();
      setCounts(json.data as UnitCounts);
    } catch {
      // Non-fatal: the occupancy strip is supplementary.
    }
  }, [propertyId]);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/v1/properties/${propertyId}`);
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setLoadError(json.error || "Failed to load property");
          return;
        }
        const data = json.data as Property;
        setProperty(data);
        setBlocks(toBlockPayloads(data));
        setLoadError(null);
      } catch (error) {
        if (!cancelled) {
          setLoadError(isUserFacingError(error) ? error.message : "Network error");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  const errors = validateBlocks(blocks, property?.purpose ?? null);
  const summary = summarizeStructure(blocks, property?.price ?? 0, {
    layoutRents: property?.layoutRents,
    propertyPurpose: property?.purpose ?? null,
  });
  const rentHint =
    summary.units === 0
      ? "No units yet"
      : summary.minRent === summary.maxRent
        ? `${formatMoney(summary.minRent, property?.currency)} per unit`
        : `${formatMoney(summary.minRent, property?.currency)} – ${formatMoney(summary.maxRent, property?.currency)} per unit`;

  const handleSave = async () => {
    if (errors.length > 0) {
      toast.error(t("Fix the structure issues before saving."));
      return;
    }
    try {
      const updated = await updateStructure(propertyId, blocks);
      setProperty(updated);
      setBlocks(toBlockPayloads(updated));
      setEditing(false);
      setUnitsRefreshKey((k) => k + 1);
      void loadCounts();
      toast.success(t("Structure saved"), {
        description: t("Blocks, floors and units have been updated."),
      });
    } catch (error) {
      toast.error(isUserFacingError(error) ? error.message : t("Failed to save structure"));
    }
  };

  const cancelEdit = () => {
    if (property) setBlocks(toBlockPayloads(property));
    setEditing(false);
  };

  return (
    <CurrencyScope currency={property?.currency}>
      <DashboardShell
        roleName={roleName}
        nav={nav}
        title={t("Manage structure")}
        subtitle={
          property ? `${property.title} · blocks, floors and units` : "Blocks, floors and units"
        }
      >
        <div className="mb-4">
          <Button asChild variant="ghost" size="sm">
            <Link href={backHref}>
              <ArrowLeft className="mr-1 h-4 w-4" /> <T>{"Back to portfolio"}</T>
            </Link>
          </Button>
        </div>

        {loading ? (
          <p className="text-muted-foreground">
            <T>{"Loading structure…"}</T>
          </p>
        ) : loadError ? (
          <div className="rounded-2xl border border-destructive/40 bg-destructive/5 p-6 text-sm text-destructive">
            {loadError}
          </div>
        ) : (
          <div className="max-w-5xl space-y-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <StatCard label="Blocks" value={summary.blocks} icon={Layers} />
              <StatCard label="Floors" value={summary.floors} icon={Building2} />
              <StatCard label="Units" value={summary.units} icon={DoorOpen} />
              <StatCard
                label="Monthly rent"
                value={formatMoney(summary.monthlyRent, property?.currency)}
                hint={rentHint}
                icon={Wallet}
              />
            </div>
            {counts && (
              <div className="rounded-2xl border border-border bg-card px-5 py-3 text-sm">
                <p className="text-muted-foreground">
                  <T>{"Current occupancy"}</T>{" "}
                  <span className="text-xs">
                    <T>{"(saved units — structure edits don't move tenants)"}</T>
                  </span>
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {OCCUPANCY_LEGEND.map(({ key, label, dot }) => (
                    <div key={key} className="min-w-0">
                      <p className="font-display text-xl font-semibold tabular-nums">
                        {counts[key]}
                      </p>
                      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                        <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${dot}`} />
                        <T>{label ?? ""}</T>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {property && canEditProperty && (
              <PropertyStatusControl property={property} onChange={setProperty} />
            )}

            {/* Billing rules are money decisions: the owner or property manager (decisions 2026-12-03). */}
            {property && (user?.role === "admin" || user?.role === "system-admin") && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
                <div>
                  <p className="font-medium">
                    <T>{"Billing settings"}</T>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    <T>{"Due day, deposit, notice, late fee and water rate for this property."}</T>
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="rounded-full"
                  onClick={() => setBillingOpen(true)}
                >
                  <T>{"Billing settings"}</T>
                </Button>
              </div>
            )}
            {billingOpen && (
              <BillingSettingsDialog
                propertyId={propertyId}
                onClose={() => setBillingOpen(false)}
              />
            )}

            {property && canEnterWater && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
                <div>
                  <p className="font-medium">
                    <T>{"Water readings"}</T>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    <T>
                      {"Each unit's meter reading for the month, charged on the tenant's invoice."}
                    </T>
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="rounded-full"
                  onClick={() => setWaterOpen(true)}
                >
                  <T>{"Enter readings"}</T>
                </Button>
              </div>
            )}
            {waterOpen && (
              <WaterReadingsDialog propertyId={propertyId} onClose={() => setWaterOpen(false)} />
            )}

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg">
                    <T>{"Structure"}</T>
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    <T>{"Blocks, floors and how many units each floor holds."}</T>
                  </p>
                </div>
                {!editing && canEditProperty && (
                  <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                    <Pencil className="mr-1 h-4 w-4" /> <T>{"Edit"}</T>
                  </Button>
                )}
              </div>

              {editing ? (
                <>
                  <PropertyStructureEditor
                    blocks={blocks}
                    onChange={setBlocks}
                    baseRent={property?.price ?? 0}
                    propertyPurpose={property?.purpose ?? null}
                    disabled={pending}
                    newBlock={newBlock}
                    typePreset={preset}
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <Button onClick={handleSave} disabled={pending || errors.length > 0}>
                      {pending ? (
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="mr-1 h-4 w-4" />
                      )}
                      <T>{"Save structure"}</T>
                    </Button>
                    <Button variant="outline" onClick={cancelEdit} disabled={pending}>
                      <T>{"Cancel"}</T>
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        {
                          "Occupied units are preserved; blocks and floors holding tenants cannot be removed."
                        }
                      </T>
                    </p>
                  </div>
                </>
              ) : (
                <PropertyStructurePreview blocks={blocks} />
              )}
            </section>

            {canManageUnits && (
              <section className="space-y-3">
                <ServiceFeesManager propertyId={propertyId} />
              </section>
            )}

            <section className="space-y-3">
              <div>
                <h2 className="font-display text-lg">
                  <T>{"Units"}</T>
                </h2>
                <p className="text-xs text-muted-foreground">
                  <T>{"Every unit in this property, with its details and per-unit actions."}</T>
                </p>
              </div>
              <PropertyUnitsTable
                propertyId={propertyId}
                blocks={property?.blocks ?? []}
                baseRent={property?.price ?? 0}
                layoutRents={property?.layoutRents}
                propertyPurpose={property?.purpose}
                refreshKey={unitsRefreshKey}
                onChanged={loadCounts}
                canManage={canManageUnits}
              />
            </section>
          </div>
        )}
      </DashboardShell>
    </CurrencyScope>
  );
}
