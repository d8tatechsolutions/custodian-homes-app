"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useLanguage, useT } from "@/lib/i18n/client";
import { formatDateIn } from "@/lib/i18n/dates";
import { cn } from "@/lib/utils";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** A moment's day in East Africa Time: "2026-12-11". */
export function eatDay(moment: string | number | Date): string {
  return new Date(new Date(moment).getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** A month's weeks, Monday first; "" for the days of other months. */
export function monthGrid(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [
    ...Array<string>(lead).fill(""),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];
  return [...cells, ...Array<string>((7 - (cells.length % 7)) % 7).fill("")];
}

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** The visits as a month: a day with visits shows how many; choosing it lists them. */
export function VisitCalendar({
  visits,
  day,
  onDay,
}: {
  visits: { startsAt: string }[];
  day: string;
  onDay: (day: string) => void;
}) {
  const t = useT();
  const language = useLanguage();
  const today = eatDay(Date.now());
  const [month, setMonth] = useState((day || today).slice(0, 7));
  const counts = new Map<string, number>();
  for (const v of visits) {
    const key = eatDay(v.startsAt);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label={t("Previous month")}
          onClick={() => setMonth(shiftMonth(month, -1))}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <p className="font-medium capitalize" aria-live="polite">
          {formatDateIn(language, new Date(`${month}-01T00:00:00Z`), {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}
        </p>
        <Button
          variant="outline"
          size="icon"
          aria-label={t("Next month")}
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-sm">
        {DAY_NAMES.map((name) => (
          <span key={name} className="truncate py-1 text-xs text-muted-foreground">
            {t(name)}
          </span>
        ))}
        {monthGrid(month).map((cell, i) => {
          if (!cell) return <span key={`blank-${month}-${String(i)}`} />;
          const count = counts.get(cell) ?? 0;
          return (
            <button
              key={cell}
              type="button"
              aria-pressed={day === cell}
              aria-label={`${cell}: ${count === 1 ? t("1 visit") : t("{count} visits", { count })}`}
              onClick={() => onDay(day === cell ? "" : cell)}
              className={cn(
                "flex min-h-11 flex-col items-center justify-center rounded-lg",
                day === cell
                  ? "bg-primary text-primary-foreground"
                  : count > 0
                    ? "bg-primary/10 font-medium text-primary hover:bg-primary/20"
                    : "text-muted-foreground hover:bg-muted",
                cell === today && "ring-1 ring-primary",
              )}
            >
              <span className="tabular-nums">{Number(cell.slice(8))}</span>
              {count > 0 && <span className="text-[10px] leading-none">{count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
