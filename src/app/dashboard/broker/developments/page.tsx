"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { brokerNav } from "@/config/dashboardNav";
import { useT } from "@/lib/i18n/client";

interface Row {
  id: string;
  name: string;
  location: string;
  status: string;
  commissionPercent: number;
}

/** New developments this broker may sell (decision 2026-12-03). */
export default function BrokerDevelopmentsPage() {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    fetch("/api/v1/broker/developments", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((json) => setRows(Array.isArray(json.data) ? json.data : []))
      .catch(() => setRows([]));
  }, []);
  return (
    <DashboardShell
      roleName="Broker"
      nav={brokerNav}
      title="Developments"
      subtitle="Projects you sell for developers. The developer credits you when a buyer you brought reserves."
    >
      {!rows ? (
        <p className="text-sm text-muted-foreground">
          <T>{"Loading…"}</T>
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          <T>{"No developer has added you to a project yet."}</T>
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4"
            >
              <div>
                <p className="font-medium">{r.name}</p>
                <p className="text-sm text-muted-foreground">
                  {r.location} · {t("{rate}% commission", { rate: String(r.commissionPercent) })}
                </p>
              </div>
              {r.status === "selling" || r.status === "completed" ? (
                <Link
                  href={`/marketplace/developments/${r.id}`}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  <T>{"Open the project page"}</T>
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </DashboardShell>
  );
}
