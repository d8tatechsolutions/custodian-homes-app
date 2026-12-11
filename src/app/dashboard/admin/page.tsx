"use client";

import { Building2, Plus, TrendingUp, Users } from "lucide-react";
import Link from "next/link";
import { TitleCell } from "@/components/common/TitleCell";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { StatCard } from "@/components/StatCard";
import { VerificationBanner } from "@/components/settings/VerificationBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { adminNav as nav } from "@/config/dashboardNav";
import { moneyFigure, useAmounts } from "@/hooks/use-amounts";
import { useCaretakers } from "@/hooks/use-caretakers";
import { useProperties } from "@/hooks/use-properties";
import { useTenants } from "@/hooks/use-tenants";
import { useUnitSummary } from "@/hooks/use-unit-summary";
import { formatPeriod } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { propertyTypeLabel } from "@/lib/property-types";
import { statusLabel } from "@/lib/status-labels";

const AdminDashboard = () => {
  const t = useT();
  const { properties, loading } = useProperties();
  const { tenants } = useTenants();
  const { caretakers } = useCaretakers();
  const { amounts, loading: amountsLoading } = useAmounts();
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

  const amountBars = [
    { label: "Potential", value: amounts.potentialMonthlyRent },
    { label: "Contracted", value: amounts.contractedRent },
    { label: "Collected", value: amounts.rentCollected },
  ];
  const maxAmount = Math.max(...amountBars.map((b) => b.value), 1);
  const hasAmounts = amountBars.some((b) => b.value > 0);

  return (
    <DashboardShell
      roleName="Owner"
      nav={nav}
      title={t("Portfolio overview")}
      subtitle="Your buildings, people, and performance at a glance."
    >
      <VerificationBanner />
      <div className="mb-6 flex justify-end">
        <Button asChild className="rounded-full">
          <Link href="/dashboard/admin/portfolio">
            <Plus className="mr-2 h-4 w-4" />
            <T>{"New property"}</T>
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-4 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard
          label="Total properties"
          value={loading ? "..." : total}
          icon={Building2}
          href="/dashboard/admin/portfolio"
        />
        <StatCard
          label="Tenants"
          value={tenants.length}
          icon={Users}
          href="/dashboard/admin/tenants"
        />
        <StatCard
          label="Caretakers"
          value={caretakers.length}
          icon={Users}
          href="/dashboard/admin/team"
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
          href="/dashboard/admin/reports"
        />
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-2xl border border-border bg-card p-6 shadow-soft">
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
            <T>{"Rent collected"}</T>
          </p>
          <p className="mt-2 font-display text-4xl font-semibold">
            {amountsLoading ? "…" : moneyFigure(amounts, "rentCollected")}
          </p>
          <p className="mt-1 text-sm text-secondary-foreground/70">
            {amounts.period
              ? t("{period} · {count} invoices", {
                  period: t(formatPeriod(amounts.period)),
                  count: amounts.invoiceCount,
                })
              : "No amount data yet"}
          </p>
          <dl className="mt-5 space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-secondary-foreground/70">
                <T>{"Potential monthly rent (snapshot)"}</T>
              </dt>
              <dd className="whitespace-nowrap font-medium">
                {amountsLoading ? "…" : moneyFigure(amounts, "potentialMonthlyRent")}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-secondary-foreground/70">
                <T>{"Contracted rent"}</T>
              </dt>
              <dd className="whitespace-nowrap font-medium">
                {amountsLoading ? "…" : moneyFigure(amounts, "contractedRent")}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-secondary-foreground/60">
            <T>
              {"Contracted and collected cover the period above; potential is a current snapshot."}
            </T>
          </p>
          <div className="mt-6 flex h-24 gap-3">
            {amountBars.map((bar) => (
              <div
                key={bar.label}
                className="flex h-full min-w-0 flex-1 flex-col items-center gap-1.5"
              >
                {/* Bars are placed against a box of known height: a percentage height
                    inside an auto-height flex item resolves to zero. */}
                <div className="relative w-full flex-1">
                  <div
                    className="absolute inset-x-0 bottom-0 rounded-t-sm gradient-warm transition-all duration-700"
                    style={{
                      height: hasAmounts
                        ? `${Math.max(4, Math.round((bar.value / maxAmount) * 100))}%`
                        : "0%",
                    }}
                  />
                </div>
                <span className="max-w-full text-center text-[10px] uppercase leading-tight tracking-wide text-secondary-foreground/70 [overflow-wrap:anywhere]">
                  <T>{bar.label ?? ""}</T>
                </span>
              </div>
            ))}
          </div>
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
              {loading ? (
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
                      <TitleCell href={`/dashboard/admin/portfolio/${p._id}/structure`}>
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
                        {(p.caretakerIds ?? []).map((id) => {
                          const c = caretakers.find((x) => x.id === id);
                          return (
                            <div
                              key={id}
                              className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-card gradient-warm text-[10px] font-semibold text-primary-foreground"
                            >
                              {c?.name
                                .split(" ")
                                .map((n) => n[0])
                                .join("")}
                            </div>
                          );
                        })}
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

export default AdminDashboard;
