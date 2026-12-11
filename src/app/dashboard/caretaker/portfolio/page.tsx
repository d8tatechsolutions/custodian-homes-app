"use client";

import {
  Bath,
  BedDouble,
  Building2,
  CheckCircle2,
  DoorOpen,
  Layers,
  MapPin,
  Pencil,
  Plus,
  Ruler,
  Trash2,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { LoadError } from "@/components/common/LoadError";
import { DashboardShell } from "@/components/DashboardShell";
import { DeletePropertyDialog } from "@/components/dialogs/DeletePropertyDialog";
import { PropertyDialog } from "@/components/dialogs/PropertyDialog";
import { T } from "@/components/i18n/T";
import { PropertyCover } from "@/components/property/PropertyCover";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { ALL_OWNERS, matchesOwner, OwnerFilter, OwnerTag } from "@/components/team/TeamOwners";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";
import { useOpenedOnce } from "@/hooks/use-opened-once";
import { type Property, useProperties } from "@/hooks/use-properties";
import { useTeamOwners } from "@/hooks/use-team";
import { useUnitSummary } from "@/hooks/use-unit-summary";
import { formatMoney } from "@/lib/currency";

import { useT } from "@/lib/i18n/client";
import { matchesQuery } from "@/lib/search";

const statusClass: Record<string, string> = {
  available: "bg-success/15 text-success",
  occupied: "bg-primary/15 text-primary",
  maintenance: "bg-warning/15 text-warning",
};

const statusLabel: Record<string, string> = {
  available: "Vacant",
  occupied: "Occupied",
  maintenance: "Maintenance",
};

const CaretakerPortfolioPage = () => {
  const t = useT();
  const nav = useCaretakerNav();
  const { user } = useAuth();
  const { properties, loading, error, refetch } = useProperties();
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Property | null>(null);
  const [deleting, setDeleting] = useState<Property | null>(null);
  const createMounted = useOpenedOnce(createOpen);
  const editMounted = useOpenedOnce(editing !== null);
  const deleteMounted = useOpenedOnce(deleting !== null);

  const selfId = user?.id ?? "";
  // An agent on several owners' teams (decision 2026-12-10): every owner's
  // properties together, labelled, with a filter by owner.
  const owners = useTeamOwners(user?.role === "caretaker");
  const [ownerFilter, setOwnerFilter] = useState(ALL_OWNERS);
  const createOwners = owners.teams.filter((team) =>
    (team.privileges ?? []).includes("create_property"),
  );
  const canCreate = owners.several
    ? createOwners.length > 0
    : (user?.privileges?.includes("create_property") ?? false);
  const canEdit = user?.privileges?.includes("edit_property") ?? false;
  const canDelete = user?.privileges?.includes("delete_assigned_property") ?? false;

  const mine = properties.filter((p) => (p.caretakerIds ?? []).includes(selfId));
  const visibleProperties = mine.filter(
    (p) => matchesQuery(query, p.title, p.location) && matchesOwner(owners, ownerFilter, p._id),
  );

  // Exact unit counts (decision 2026-11-30), over the properties on this page.
  const units = useUnitSummary();
  const unitTotals = mine.reduce(
    (sum, p) => {
      const c = units.byProperty[p._id];
      if (!c) return sum;
      return {
        total: sum.total + c.total,
        occupied: sum.occupied + c.occupied,
        available: sum.available + c.available,
        maintenance: sum.maintenance + c.maintenance,
      };
    },
    { total: 0, occupied: 0, available: 0, maintenance: 0 },
  );
  const unitValue = (n: number) => (units.loading ? "…" : n);
  const unitHint = units.loading ? undefined : t("of {total} units", { total: unitTotals.total });

  const handleEdit = (property: Property) => {
    const ownerApproved = owners.several
      ? owners.ownerOf(property._id) !== null
      : property.ownerId === (user?.managedByOwnerId ?? "");
    if (!ownerApproved) {
      toast.error(t("You can only edit properties owned by the landlord you manage for."));
      return;
    }
    setEditing(property);
  };

  const handleDelete = (property: Property) => {
    const ownerApproved = owners.several
      ? owners.ownerOf(property._id) !== null
      : property.ownerId === (user?.managedByOwnerId ?? "");
    if (!ownerApproved) {
      toast.error(t("You can only delete properties owned by the landlord you manage for."));
      return;
    }
    setDeleting(property);
  };

  return (
    <DashboardShell
      roleName="Caretaker"
      nav={nav}
      title={t("My portfolio")}
      subtitle="Every property under your care at a glance."
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-4 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard
          label="Assigned"
          value={loading ? "…" : visibleProperties.length}
          icon={Building2}
        />
        <StatCard
          label="Occupied units"
          value={unitValue(unitTotals.occupied)}
          hint={unitHint}
          icon={CheckCircle2}
        />
        <StatCard
          label="Vacant units"
          value={unitValue(unitTotals.available)}
          hint={unitHint}
          icon={DoorOpen}
        />
        <StatCard
          label="Units under maintenance"
          value={unitValue(unitTotals.maintenance)}
          hint={unitHint}
          icon={Wrench}
        />
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t("Search properties…")}
          className="w-full sm:w-64"
        />
        <OwnerFilter owners={owners} value={ownerFilter} onChange={setOwnerFilter} />
        {canCreate && (
          <Button className="rounded-full" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            <T>{"Add property"}</T>
          </Button>
        )}
      </div>

      <div className="mt-6">
        {loading ? (
          <p className="text-muted-foreground">
            <T>{"Loading properties…"}</T>
          </p>
        ) : error ? (
          <LoadError message={error} />
        ) : visibleProperties.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
            <Building2 className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-display text-xl">
              <T>{query.trim() ? "No properties match your search." : "No properties yet."}</T>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>
                {query.trim()
                  ? "Try a different search."
                  : "The owner will assign properties to you from their portfolio."}
              </T>
            </p>
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {visibleProperties.map((p) => {
              const showEdit = canEdit;
              const showDelete = canDelete && (p.caretakerIds ?? []).includes(selfId);
              const showActions = showEdit || showDelete;
              return (
                <div key={p._id} className="relative">
                  <Link
                    href={`/dashboard/caretaker/portfolio/${p._id}/structure`}
                    className="group block"
                  >
                    <div className="h-full overflow-hidden rounded-2xl border border-border bg-card shadow-soft transition-all hover:shadow-elevated">
                      <div className="relative h-40">
                        <PropertyCover
                          images={p.images}
                          title={p.title}
                          sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                          badgeClassName="left-3 top-3"
                          showDots={false}
                          imageClassName="transition-transform duration-300 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                        <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
                          <span className="rounded-full bg-background/90 px-3 py-1 text-xs font-medium">
                            {formatMoney(p.price, p.currency)}
                            <T>{"/mo advertised property rate"}</T>
                          </span>
                          <Badge
                            className={`${statusClass[p.status]} capitalize hover:opacity-100`}
                          >
                            {statusLabel[p.status]}
                          </Badge>
                        </div>
                      </div>
                      <div className="p-5">
                        <h3 className="font-display text-lg font-semibold group-hover:underline">
                          {p.title}
                        </h3>
                        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3.5 w-3.5" />
                          {p.location}
                        </p>
                        <OwnerTag owners={owners} propertyId={p._id} className="mt-2" />
                        {(units.byProperty[p._id]?.total ?? 0) > 0 && (
                          <p className="mt-2 text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {units.byProperty[p._id].available} <T>{"of"}</T>{" "}
                              {units.byProperty[p._id].total} <T>{"units vacant"}</T>
                            </span>
                            {units.byProperty[p._id].occupied > 0 &&
                              ` · ${t("{count} occupied", { count: units.byProperty[p._id].occupied })}`}
                            {units.byProperty[p._id].maintenance > 0 &&
                              ` · ${t("{count} under maintenance", { count: units.byProperty[p._id].maintenance })}`}
                          </p>
                        )}
                        <div className="mt-4 flex items-center gap-4 border-t border-border pt-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <BedDouble className="h-3.5 w-3.5" />
                            {p.beds} <T>{"bd"}</T>
                          </span>
                          <span className="flex items-center gap-1">
                            <Bath className="h-3.5 w-3.5" />
                            {p.baths} <T>{"ba"}</T>
                          </span>
                          <span className="flex items-center gap-1">
                            <Ruler className="h-3.5 w-3.5" />
                            {p.area} m²
                          </span>
                        </div>
                      </div>
                    </div>
                  </Link>
                  {showActions && (
                    <div className="absolute right-4 top-4 z-10 flex gap-2">
                      {showEdit && (
                        <Button
                          asChild
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8 rounded-full shadow-soft"
                          aria-label={`Manage structure for ${p.title}`}
                        >
                          <Link href={`/dashboard/caretaker/portfolio/${p._id}/structure`}>
                            <Layers className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      )}
                      {showEdit && (
                        <Button
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8 rounded-full shadow-soft"
                          aria-label={`Edit ${p.title}`}
                          onClick={() => handleEdit(p)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      {showDelete && (
                        <Button
                          size="icon"
                          variant="destructive"
                          className="h-8 w-8 rounded-full shadow-soft"
                          aria-label={`Delete ${p.title}`}
                          onClick={() => handleDelete(p)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {createMounted && (
        <PropertyDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          mode="create"
          allowCaretakerIds={false}
          ownerChoices={owners.several ? createOwners : undefined}
          onSuccess={refetch}
        />
      )}

      {editMounted && (
        <PropertyDialog
          open={editing !== null}
          onOpenChange={(next) => {
            if (!next) setEditing(null);
          }}
          mode="edit"
          property={editing}
          allowCaretakerIds={false}
          onSuccess={refetch}
        />
      )}

      {deleteMounted && (
        <DeletePropertyDialog
          open={deleting !== null}
          onOpenChange={(next) => {
            if (!next) setDeleting(null);
          }}
          property={deleting}
          onDeleted={refetch}
        />
      )}
    </DashboardShell>
  );
};

export default CaretakerPortfolioPage;
