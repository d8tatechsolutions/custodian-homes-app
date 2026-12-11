"use client";

import { Banknote, CheckCircle2, Clock, Download, TrendingUp, Wrench } from "lucide-react";
import { toast } from "sonner";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { OwnerReportSectionGate } from "@/components/reports/OwnerReportSection";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { adminNav as nav } from "@/config/dashboardNav";
import { moneyFigure, useAmounts } from "@/hooks/use-amounts";
import { useProperties } from "@/hooks/use-properties";
import { useTaskSummary } from "@/hooks/use-task-summary";
import { useUnitSummary } from "@/hooks/use-unit-summary";
import { formatPeriod, toISODate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { propertyTypeLabel } from "@/lib/property-types";

const AdminReportsPage = () => {
  const t = useT();
  const { properties } = useProperties();
  const { amounts } = useAmounts();
  // Exact totals from the server (the task list stops at one page of 100).
  const taskSummary = useTaskSummary();

  const occupied = properties.filter((p) => p.status === "occupied").length;
  // Occupancy counts units, not properties (decision 2026-11-30).
  const units = useUnitSummary();
  const occupancy = units.total > 0 ? Math.round((units.occupied / units.total) * 100) : 0;
  const billed = amounts.rentBilled;
  const collected = amounts.rentCollected;
  const outstanding = amounts.rentOutstanding;
  const collectionRate = billed > 0 ? Math.round((collected / billed) * 100) : 0;
  const doneTasks = taskSummary.done;
  const pendingTasks = taskSummary.pending;

  const byType: Record<string, number> = {};
  properties.forEach((p) => {
    byType[p.type] = (byType[p.type] ?? 0) + 1;
  });

  const exportJson = () => {
    const report = {
      generatedAt: new Date().toISOString(),
      portfolio: {
        period: amounts.period,
        properties: properties.length,
        occupied,
        occupancyPercent: occupancy,
        units: units.total,
        unitsOccupied: units.occupied,
        unitsVacant: units.available,
        unitsUnderMaintenance: units.maintenance,
        potentialMonthlyRent: amounts.potentialMonthlyRent,
        occupiedMonthlyRent: amounts.occupiedMonthlyRent,
        contractedRent: amounts.contractedRent,
      },
      revenue: {
        period: amounts.period,
        rentBilled: billed,
        rentCollected: collected,
        rentOutstanding: outstanding,
        collectionRatePercent: collectionRate,
        invoiceCount: amounts.invoiceCount,
      },
      maintenance: {
        totalTasks: taskSummary.total,
        completedTasks: doneTasks,
        pendingTasks,
      },
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `custodian-homes-report-${toISODate(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t("Report downloaded"));
  };

  return (
    <DashboardShell
      roleName="Owner"
      nav={nav}
      title={t("Reports & Analytics")}
      subtitle="Financial performance, occupancy metrics, and operational summaries."
    >
      <div className="mb-6 flex justify-end">
        <Button className="rounded-full" onClick={exportJson}>
          <Download className="mr-2 h-4 w-4" />
          <T>{"Export report"}</T>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-4 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard
          label="Occupancy rate"
          value={units.loading ? "…" : `${occupancy}%`}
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
        />
        <StatCard
          label="Collection rate"
          value={billed > 0 ? `${collectionRate}%` : "—"}
          icon={Banknote}
          hint={
            amounts.period
              ? t("{period} · {count} invoices", {
                  period: t(formatPeriod(amounts.period)),
                  count: amounts.invoiceCount,
                })
              : "No amount data yet"
          }
        />
        <StatCard
          label="Rent outstanding"
          value={moneyFigure(amounts, "rentOutstanding")}
          icon={Clock}
          hint="Unpaid invoices this period"
        />
        <StatCard
          label="Resolved tasks"
          value={doneTasks}
          icon={CheckCircle2}
          hint={t("{count} pending maintenance", { count: pendingTasks })}
        />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-6 shadow-soft">
          <h3 className="font-display text-lg font-semibold">
            <T>{"Portfolio breakdown"}</T>
          </h3>
          <p className="text-xs text-muted-foreground">
            <T>{"Properties grouped by type"}</T>
          </p>
          <div className="mt-6 space-y-3">
            {Object.keys(byType).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <T>{"No properties yet."}</T>
              </p>
            ) : (
              Object.entries(byType).map(([type, count]) => (
                <div key={type} className="flex items-center justify-between text-sm">
                  <span className="capitalize">
                    <T>{propertyTypeLabel(type) ?? ""}</T>
                  </span>
                  <span className="font-medium">{count}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 shadow-soft">
          <h3 className="font-display text-lg font-semibold">
            <T>{"Maintenance health"}</T>
          </h3>
          <p className="text-xs text-muted-foreground">
            <T>{"Recent task resolution status"}</T>
          </p>
          <div className="mt-6 space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <T>{"Completed"}</T>
              </span>
              <span className="font-medium">{doneTasks}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-warning" />
                <T>{"In progress / open"}</T>
              </span>
              <span className="font-medium">{pendingTasks}</span>
            </div>
          </div>
        </div>
      </div>
      <OwnerReportSectionGate />
    </DashboardShell>
  );
};

export default AdminReportsPage;
