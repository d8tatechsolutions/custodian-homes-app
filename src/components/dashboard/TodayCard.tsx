"use client";

import { CalendarClock, Phone, Wrench } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { eatDay } from "@/components/visits/VisitCalendar";
import type { VisitRow } from "@/components/visits/VisitsView";
import { useT } from "@/lib/i18n/client";

interface TodayTask {
  _id: string;
  title: string;
  status: string;
  dueDate?: string;
  property?: string;
  assignedTo?: string;
}

const FINISHED = new Set(["done", "cancelled", "declined"]);

async function list<T>(url: string): Promise<T[]> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json.data) ? json.data : [];
  } catch {
    return [];
  }
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Nairobi",
  });

/**
 * Today, across every property and owner the person works for: the visits they
 * show people around, and the tasks due today or late.
 */
export function TodayCard({ userId }: { userId: string }) {
  const t = useT();
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [tasks, setTasks] = useState<TodayTask[]>([]);
  const [ready, setReady] = useState(false);
  const today = eatDay(Date.now());

  useEffect(() => {
    let ignore = false;
    void Promise.all([
      list<VisitRow>("/api/v1/visits?when=upcoming"),
      list<TodayTask>("/api/v1/tasks?limit=100"),
    ]).then(([v, k]) => {
      if (ignore) return;
      setVisits(v.filter((row) => eatDay(row.startsAt) === eatDay(Date.now())));
      setTasks(
        k.filter(
          (task) =>
            !FINISHED.has(task.status) &&
            Boolean(task.dueDate) &&
            String(task.dueDate).slice(0, 10) <= eatDay(Date.now()) &&
            (!task.assignedTo || task.assignedTo === userId),
        ),
      );
      setReady(true);
    });
    return () => {
      ignore = true;
    };
  }, [userId]);

  if (!ready) return null;
  const late = (task: TodayTask) => String(task.dueDate).slice(0, 10) < today;

  return (
    <section
      aria-labelledby="today-title"
      className="mb-6 rounded-2xl border border-border bg-card p-5 shadow-soft"
    >
      <h2 id="today-title" className="font-display text-lg font-semibold">
        <T>{"Today"}</T>
      </h2>
      {visits.length === 0 && tasks.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">
          <T>{"Nothing is planned for today."}</T>
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-border text-sm">
          {visits.map((v) => (
            <li key={v.id} className="flex gap-3 py-2.5">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <Link href="/dashboard/caretaker/visits" className="font-medium hover:underline">
                  <span className="tabular-nums">{time(v.startsAt)}</span> · {t("Visit")}
                  {v.unitName ? ` · ${t("Unit {name}", { name: v.unitName })}` : ""}
                </Link>
                <p className="text-muted-foreground">
                  {[v.propertyTitle, v.tenant.name].filter(Boolean).join(" · ")}
                </p>
              </div>
              {v.tenant.phone && (
                <a
                  href={`tel:${v.tenant.phone}`}
                  aria-label={t("Call {name}", { name: v.tenant.name })}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border text-primary"
                >
                  <Phone className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
            </li>
          ))}
          {tasks.map((task) => (
            <li key={task._id} className="flex gap-3 py-2.5">
              <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <Link href="/dashboard/caretaker/tasks" className="font-medium hover:underline">
                  {task.title}
                </Link>
                {task.property ? <p className="text-muted-foreground">{task.property}</p> : null}
              </div>
              {late(task) && (
                <Badge variant="outline" className="shrink-0 self-start text-destructive">
                  <T>{"Overdue"}</T>
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
