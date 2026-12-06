"use client";

import { Building2, TrendingUp, Users } from "lucide-react";
import { SignupsChart } from "@/components/admin/SignupsChart";
import { TitleCell } from "@/components/common/TitleCell";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { systemAdminNav as nav } from "@/config/dashboardNav";
import { useCaretakers } from "@/hooks/use-caretakers";
import { useProperties } from "@/hooks/use-properties";
import { useTenants } from "@/hooks/use-tenants";
import { useUnitSummary } from "@/hooks/use-unit-summary";
import { useT } from "@/lib/i18n/client";
import { propertyTypeLabel } from "@/lib/property-types";
import { statusLabel } from "@/lib/status-labels";

const initials = (name?: string) =>
  (name ?? "")
    .split(" ")
    .map((n) => n[0])
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase();

const SystemAdminDashboard = () => {
  const t = useT();
  const { properties, loading: propertiesLoading } = useProperties();
  const { tenants, loading: tenantsLoading } = useTenants();
  const { caretakers } = useCaretakers();

  const total = properties.length;
  // Occupancy and vacancy count units (decision 2026-11-30), not whole properties.
  const units = useUnitSummary();
  const occupancy = units.total > 0 ? Math.round((units.occupied / units.total) * 100) : 0;
  const vacantOf = (id: string) => {
    const c = units.byProperty[id];
    return c ? `${c.available} / ${c.total}` : "—";
  };

  const typeCounts = new Map<string, number>();
  for (const property of properties) {
    typeCounts.set(property.type, (typeCounts.get(property.type) ?? 0) + 1);
  }
  const distribution = [...typeCounts.entries()].map(([type, count]) => ({
    type: propertyTypeLabel(type),
    count,
  }));
  const max = Math.max(...distribution.map((d) => d.count), 1);

  const caretakerNameById = new Map(caretakers.map((c) => [c.id, c.name]));

  return (
    <DashboardShell
      roleName="System Administrator"
      nav={nav}
      title={t("Platform overview")}
      subtitle="Properties, tenants, and caretakers across every owner."
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-4 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard
          label="Total properties"
          value={propertiesLoading ? "..." : total}
          icon={Building2}
          href="/dashboard/system-admin/portfolio"
        />
        <StatCard
          label="Tenants"
          value={tenantsLoading ? "..." : tenants.length}
          icon={Users}
          href="/dashboard/system-admin/tenants"
        />
        <StatCard
          label="Caretakers"
          value={caretakers.length}
          icon={Users}
          href="/dashboard/system-admin/caretakers"
        />
        <StatCard
          label="Occupancy"
          value={units.loading ? "..." : `${occupancy}%`}
          icon={TrendingUp}
          hint={
            units.loading
              ? "…"
              : t("{occupied} of {total} units occupied · {vacant} vacant", {
                  occupied: units.occupied,
                  total: units.total,
                  vacant: units.available,
                })
          }
          href="/dashboard/system-admin/portfolio"
        />
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-6 shadow-soft lg:col-span-2">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl font-semibold">
              <T>{"Property distribution"}</T>
            </h3>
            <span className="text-xs text-muted-foreground">
              <T>{"By type"}</T>
            </span>
          </div>
          <div className="mt-6 space-y-4">
            {distribution.length === 0 && (
              <p className="text-sm text-muted-foreground">
                <T>{"No properties yet."}</T>
              </p>
            )}
            {distribution.map((d) => (
              <div key={d.type}>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-medium">{d.type}</span>
                  <span className="text-muted-foreground">{d.count}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full gradient-warm transition-all duration-1000"
                    style={{ width: `${(d.count / max) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-secondary p-6 text-secondary-foreground shadow-elevated">
          <p className="text-xs uppercase tracking-widest text-primary-glow">
            <T>{"Platform reach"}</T>
          </p>
          <p className="mt-2 font-display text-4xl font-semibold">{caretakers.length}</p>
          <p className="mt-1 text-sm text-secondary-foreground/70">
            <T>{"active caretakers"}</T>
          </p>
          <SignupsChart />
        </div>
      </div>

      <div className="mt-10">
        <h2 className="mb-4 font-display text-2xl font-semibold tracking-tight">
          <T>{"All properties"}</T>
        </h2>
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <T>{"Title"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Type"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Location"}</T>
                </TableHead>
                <TableHead className="whitespace-nowrap">
                  <T>{"Vacant units"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Caretakers"}</T>
                </TableHead>
                <TableHead className="text-right">
                  <T>{"Status"}</T>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {propertiesLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    <T>{"Loading properties..."}</T>
                  </TableCell>
                </TableRow>
              ) : properties.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    <T>{"No properties found."}</T>
                  </TableCell>
                </TableRow>
              ) : (
                properties.map((p) => (
                  <TableRow key={p._id}>
                    <TableCell className="font-medium">
                      <TitleCell href={`/dashboard/system-admin/portfolio/${p._id}/structure`}>
                        {p.title}
                      </TitleCell>
                    </TableCell>
                    <TableCell className="capitalize text-muted-foreground">{p.type}</TableCell>
                    <TableCell className="text-muted-foreground">{p.location}</TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">
                      {vacantOf(p._id)}
                    </TableCell>
                    <TableCell>
                      <div className="flex -space-x-2">
                        {(p.caretakerIds ?? []).map((id) => (
                          <div
                            key={id}
                            className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-card gradient-warm text-[10px] font-semibold text-primary-foreground"
                            title={caretakerNameById.get(id) ?? id}
                          >
                            {initials(caretakerNameById.get(id)) || "•"}
                          </div>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge variant="outline">
                        <T>{(statusLabel(p.status) || "—") ?? ""}</T>
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </DashboardShell>
  );
};

export default SystemAdminDashboard;
