"use client";

import { Banknote, CheckCircle2, Clock, Download, TrendingUp } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { moneyFigure, useAmounts } from "@/hooks/use-amounts";
import { useAuth } from "@/hooks/use-auth";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";
import { useProperties } from "@/hooks/use-properties";
import { useTaskSummary } from "@/hooks/use-task-summary";
import { useUnitSummary } from "@/hooks/use-unit-summary";
import { formatPeriod, toISODate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { statusLabel } from "@/lib/status-labels";

const STAT_COLUMNS: Record<number, string> = {
  1: "md:grid-cols-1",
  2: "md:grid-cols-2",
  3: "md:grid-cols-3",
  4: "md:grid-cols-4",
};

const CaretakerReportsPage = () => {
  const t = useT();
  const nav = useCaretakerNav();
  const { user } = useAuth();
  const privileged = user?.privileges?.includes("manage_invoices") ?? false;
  // Task numbers need "Manage tasks"; without it the server refuses them, so the
  // task cards are hidden rather than showing zeros.
  const canTasks = user?.privileges?.includes("manage_tasks") ?? false;

  const { properties, loading } = useProperties({ caretakerId: user?.id });
  const mine = useMemo(
    () => (user?.id ? properties.filter((p) => (p.caretakerIds ?? []).includes(user.id)) : []),
    [properties, user?.id],
  );
  // Exact totals from the server (the task list stops at one page of 100).
  const taskSummary = useTaskSummary({ enabled: canTasks });
  const { amounts, error: invoicesError } = useAmounts(undefined, { enabled: privileged });

  const doneTasks = taskSummary.done;
  const openTasks = taskSummary.pending;
  const billed = amounts.rentBilled;
  const collected = amounts.rentCollected;
  const outstanding = amounts.rentOutstanding;
  const collectionRate = billed > 0 ? Math.round((collected / billed) * 100) : 0;
  // Occupancy counts units on the properties in this report (decision 2026-11-30).
  const units = useUnitSummary();
  const unitTotals = mine.reduce(
    (sum, p) => {
      const c = units.byProperty[p._id];
      return c
        ? {
            total: sum.total + c.total,
            occupied: sum.occupied + c.occupied,
            available: sum.available + c.available,
          }
        : sum;
    },
    { total: 0, occupied: 0, available: 0 },
  );
  const occupancy =
    unitTotals.total > 0 ? Math.round((unitTotals.occupied / unitTotals.total) * 100) : 0;

  const exportJson = () => {
    const report = {
      generatedAt: new Date().toISOString(),
      caretaker: user?.name ?? "Caretaker",
      portfolio: mine.map((p) => ({
        title: p.title,
        status: p.status,
        units: units.byProperty[p._id]?.total ?? 0,
        unitsVacant: units.byProperty[p._id]?.available ?? 0,
      })),
      tasks: { completed: doneTasks, open: openTasks, total: taskSummary.total },
      ...(privileged
        ? {
            rent: {
              period: amounts.period,
              potentialMonthlyRent: amounts.potentialMonthlyRent,
              occupiedMonthlyRent: amounts.occupiedMonthlyRent,
              contractedRent: amounts.contractedRent,
              rentBilled: billed,
              rentCollected: collected,
              rentOutstanding: outstanding,
              invoiceCount: amounts.invoiceCount,
            },
          }
        : {}),
      occupancyPercent: occupancy,
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `custodian-homes-caretaker-report-${toISODate(new Date())}.json`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(t("Report exported"));
  };

  return (
    <DashboardShell
      roleName="Caretaker"
      nav={nav}
      title={t("Reports")}
      subtitle="A monthly snapshot of the properties you run."
    >
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          <T>{"Data up to"}</T> {toISODate(new Date())}
        </p>
        <Button variant="outline" className="rounded-full" onClick={exportJson}>
          <Download className="h-4 w-4" />
          <T>{"Export JSON"}</T>
        </Button>
      </div>

      <div
        className={`mt-6 grid gap-4 ${STAT_COLUMNS[1 + (canTasks ? 1 : 0) + (privileged ? 2 : 0)]}`}
      >
        {canTasks && (
          <StatCard
            label="Tasks completed"
            value={doneTasks}
            hint={t("{count} still open", { count: openTasks })}
            icon={CheckCircle2}
          />
        )}
        {privileged && (
          <>
            <StatCard
              label="Collected"
              value={moneyFigure(amounts, "rentCollected")}
              hint={
                amounts.period
                  ? t("for {period}", { period: t(formatPeriod(amounts.period)) })
                  : undefined
              }
              icon={Banknote}
            />
            <StatCard
              label="Outstanding"
              value={moneyFigure(amounts, "rentOutstanding")}
              icon={Clock}
            />
          </>
        )}
        <StatCard
          label="Occupancy"
          value={loading || units.loading ? "…" : `${occupancy}%`}
          hint={
            loading || units.loading
              ? "…"
              : t("{occupied} of {total} units occupied · {vacant} vacant", {
                  occupied: unitTotals.occupied,
                  total: unitTotals.total,
                  vacant: unitTotals.available,
                })
          }
          icon={TrendingUp}
        />
      </div>

      {/* Only when there is something to show: an empty grid would leave a gap. */}
      {(canTasks || privileged) && (
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {canTasks && (
            <section className="rounded-2xl border border-border bg-card p-6 shadow-soft">
              <h3 className="font-display text-lg font-semibold">
                <T>{"Task completion"}</T>
              </h3>
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <T>{"Completed"}</T>
                  </span>
                  <span className="font-medium">{doneTasks}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <T>{"In progress"}</T>
                  </span>
                  <span className="font-medium">{taskSummary.inProgress}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <T>{"Open"}</T>
                  </span>
                  <span className="font-medium">{taskSummary.open}</span>
                </div>
                <div className="relative h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-success"
                    style={{
                      width:
                        taskSummary.total > 0
                          ? `${Math.round((doneTasks / taskSummary.total) * 100)}%`
                          : "0%",
                    }}
                  />
                </div>
              </div>
            </section>
          )}

          {privileged && (
            <section className="rounded-2xl border border-border bg-card p-6 shadow-soft">
              <h3 className="font-display text-lg font-semibold">
                <T>{"Rent position"}</T>
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                <T>{"Collection figures for"}</T>{" "}
                {amounts.period ? t(formatPeriod(amounts.period)) : "—"}.
              </p>
              {invoicesError && <p className="mt-2 text-xs text-destructive">{invoicesError}</p>}
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <T>{"Billed"}</T>
                  </span>
                  <span className="font-medium">{moneyFigure(amounts, "rentBilled")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <T>{"Collected"}</T>
                  </span>
                  <span className="font-medium">{moneyFigure(amounts, "rentCollected")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <T>{"Outstanding"}</T>
                  </span>
                  <span className="font-medium">{moneyFigure(amounts, "rentOutstanding")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <T>{"Collection rate"}</T>
                  </span>
                  <span className="font-medium">{billed > 0 ? `${collectionRate}%` : "—"}</span>
                </div>
                <div className="relative h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: billed > 0 ? `${collectionRate}%` : "0%" }}
                  />
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      <section className="mt-8 rounded-2xl border border-border bg-card p-6 shadow-soft">
        <h3 className="font-display text-lg font-semibold">
          <T>{"Portfolio occupancy"}</T>
        </h3>
        <div className="mt-4 space-y-3">
          {loading ? (
            <p className="text-sm text-muted-foreground">
              <T>{"Loading properties…"}</T>
            </p>
          ) : mine.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <T>{"No properties assigned."}</T>
            </p>
          ) : (
            mine.map((p) => (
              <div key={p._id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 font-medium">
                  {p.title}
                  {(units.byProperty[p._id]?.total ?? 0) > 0 && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {units.byProperty[p._id].available} <T>{"of"}</T>{" "}
                      {units.byProperty[p._id].total} <T>{"units vacant"}</T>
                    </span>
                  )}
                </span>
                <Badge variant="outline" className="shrink-0">
                  <T>{(statusLabel(p.status) || "—") ?? ""}</T>
                </Badge>
              </div>
            ))
          )}
        </div>
      </section>
    </DashboardShell>
  );
};

export default CaretakerReportsPage;
