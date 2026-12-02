"use client";

import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { useT } from "@/lib/i18n/client";

interface MonthCount {
  month: string;
  count: number;
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function monthName(key: string): string {
  const month = Number(key.split("-")[1]);
  return MONTH_NAMES[month - 1] ?? key;
}

/** New accounts per month over the last 12 months, from `/api/v1/admin/signups`. */
export function SignupsChart() {
  const t = useT();
  const [months, setMonths] = useState<MonthCount[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/admin/signups")
      .then(async (res) => {
        if (!res.ok) throw new Error("failed");
        const json = (await res.json()) as { data?: MonthCount[] };
        if (!cancelled) setMonths(json.data ?? []);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) {
    return (
      <p className="mt-6 text-xs text-secondary-foreground/70">
        <T>{"Sign-ups could not load."}</T>
      </p>
    );
  }
  if (!months) {
    return <div className="mt-6 h-20 animate-pulse rounded-md bg-secondary-foreground/10" />;
  }

  const max = Math.max(...months.map((m) => m.count), 1);
  const total = months.reduce((sum, m) => sum + m.count, 0);

  return (
    <div className="mt-6">
      <div
        className="flex h-20 items-end gap-1.5"
        role="img"
        aria-label={t(
          total === 1
            ? "{n} new account in the last 12 months"
            : "{n} new accounts in the last 12 months",
          { n: total },
        )}
      >
        {months.map((m) => (
          <div
            key={m.month}
            title={`${t(monthName(m.month))}: ${m.count}`}
            className="flex-1 rounded-sm gradient-warm transition-all duration-700"
            // Empty months keep a sliver so the timeline stays readable.
            style={{ height: `${Math.max((m.count / max) * 100, 4)}%`, opacity: m.count ? 1 : 0.3 }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-secondary-foreground/60">
        <span>{t(monthName(months[0]?.month ?? ""))}</span>
        <span>{t(monthName(months.at(-1)?.month ?? ""))}</span>
      </div>
      <p className="mt-2 text-xs text-secondary-foreground/70">
        {t(
          total === 1
            ? "{n} new account in the last 12 months"
            : "{n} new accounts in the last 12 months",
          { n: total },
        )}
      </p>
    </div>
  );
}
