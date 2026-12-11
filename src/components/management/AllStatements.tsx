"use client";

import { Download } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney, formatTotals, sumByCurrency } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import type { ManagerStatementRow } from "@/lib/owner-reports";

const thisMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

/** A cell for Excel: quoted, and never read as a formula. */
function cell(value: string | number): string {
  const text = String(value);
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** A property manager's month across every owner: one table, one total, one file. */
export function AllStatements() {
  const t = useT();
  const [period, setPeriod] = useState(thisMonth);
  const [rows, setRows] = useState<ManagerStatementRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setRows(null);
    setFailed(false);
    try {
      const res = await fetch(`/api/v1/manager-appointments/statements?period=${period}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error();
      setRows(json.data ?? []);
    } catch {
      setFailed(true);
    }
  }, [period]);

  useEffect(() => {
    void load();
  }, [load]);

  const total = (pick: (r: ManagerStatementRow) => number) =>
    formatTotals(
      sumByCurrency(
        (rows ?? []).map((r) => ({ amount: pick(r), currency: r.statement.currency })),
        (r) => r.amount,
        (r) => r.currency,
      ),
    );

  const columns: [string, (r: ManagerStatementRow) => number][] = [
    ["Billed", (r) => r.statement.billed],
    ["Collected", (r) => r.statement.collected],
    ["Management fee", (r) => r.statement.fee],
    ["Repairs", (r) => r.statement.repairs],
    ["Still to send to the owner", (r) => r.statement.dueToOwner],
    ["Fee due to the manager", (r) => r.statement.feeDueToManager],
  ];

  const download = () => {
    const lines = [
      [t("Owner"), t("Property"), t("Currency"), ...columns.map(([label]) => t(label))],
      ...(rows ?? []).map((r) => [
        r.ownerName,
        r.propertyTitle,
        r.statement.currency,
        ...columns.map(([, pick]) => pick(r)),
      ]),
    ];
    const csv = `﻿${lines.map((line) => line.map(cell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `statements-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section aria-labelledby="all-statements">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="all-statements" className="font-display text-xl font-semibold">
            <T>{"All owners, one statement"}</T>
          </h2>
          <p className="text-sm text-muted-foreground">
            <T>{"The month of every property you manage, owner by owner."}</T>
          </p>
        </div>
        <div className="flex w-full items-end gap-2 sm:w-auto">
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor="all-statements-month">{t("Month")}</Label>
            <Input
              id="all-statements-month"
              type="month"
              value={period}
              max={thisMonth()}
              onChange={(e) => e.target.value && setPeriod(e.target.value)}
            />
          </div>
          <Button
            variant="outline"
            className="rounded-full"
            disabled={!rows?.length}
            onClick={download}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <T>{"Excel"}</T>
          </Button>
        </div>
      </div>
      {failed ? (
        <LoadError message="Could not load the statement." />
      ) : !rows ? (
        <p className="text-sm text-muted-foreground">
          <T>{"Loading…"}</T>
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          <T>{"You managed no properties in this month."}</T>
        </p>
      ) : (
        <div className="rounded-2xl border border-border bg-card shadow-soft">
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.appointmentId} className="p-4">
                <p className="font-medium">{r.propertyTitle || t("A property")}</p>
                <p className="text-sm text-muted-foreground">
                  {t("Owner: {name}", { name: r.ownerName || "—" })}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm lg:grid-cols-5">
                  {columns
                    .filter(([label]) =>
                      r.statement.rentTo === "manager"
                        ? label !== "Fee due to the manager"
                        : label !== "Still to send to the owner",
                    )
                    .map(([label, pick]) => (
                      <div key={label} className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{t(label)}</dt>
                        <dd className="tabular-nums">
                          {formatMoney(pick(r), r.statement.currency)}
                        </dd>
                      </div>
                    ))}
                </dl>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-b-2xl border-t border-border bg-muted/40 p-4 text-sm font-medium lg:grid-cols-3">
            {columns.map(([label, pick]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs font-normal text-muted-foreground">{t(label)}</dt>
                <dd className="tabular-nums">{total(pick)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
