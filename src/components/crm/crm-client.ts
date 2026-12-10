"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { SalesPermission } from "@/lib/crm/permissions";

/** Data and helpers shared by every sales-system (CRM) screen. */

export type CrmRole = "admin" | "caretaker" | "broker";

export interface CrmProject {
  id: string;
  name: string;
  status: string;
  zone: string;
  country: string;
  location: string;
  brokersMayHold: boolean;
}

export interface CrmMe {
  kind: "developer" | "staff" | "broker";
  userId: string;
  developerId: string;
  title: "sales" | "front_desk" | "finance" | null;
  permissions: SalesPermission[];
  pendingApprovals: number;
  projects: CrmProject[];
  team: { id: string; name: string; title: string }[];
  switches: { sms: boolean; identity: boolean };
}

export interface Crm {
  me: CrmMe;
  role: CrmRole;
  /** `/dashboard/<role>/crm` */
  base: string;
  /** The developer a broker acts for ("" for staff and developers). */
  developer: string;
  /** `/api/v1/crm<path>` with the broker's developer added. */
  api: (
    path: string,
    params?: Record<string, string | number | boolean | undefined | null>,
  ) => string;
  /** A screen link inside the sales system, keeping the broker's developer. */
  href: (path: string) => string;
  can: (permission: SalesPermission) => boolean;
  isDeveloper: boolean;
  seesMoney: boolean;
  reload: () => void;
}

export const CrmContext = createContext<Crm | null>(null);

export function useCrm(): Crm {
  const crm = useContext(CrmContext);
  if (!crm) throw new Error("useCrm outside the sales system");
  return crm;
}

export function buildQuery(
  params: Record<string, string | number | boolean | undefined | null> = {},
): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    q.set(key, value === true ? "1" : String(value));
  }
  const text = q.toString();
  return text ? `?${text}` : "";
}

/** Server answers as `{ data }` or `{ error }`; an error carries the server's own words. */
export async function crmSend<T = unknown>(
  url: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!res.ok) throw new Error(json.error || "Something went wrong");
  return json.data as T;
}

/** Loads `url` (null: wait) and reloads on demand; keeps the last data while reloading. */
export function useCrmData<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(url));
  const [tick, setTick] = useState(0);
  const current = useRef(url);
  current.current = url;

  useEffect(() => {
    if (!url) return;
    let alive = true;
    setLoading(true);
    // `tick` forces a reload of the same address.
    void tick;
    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
        if (!alive) return;
        if (!res.ok) {
          setError(json.error || "Could not load");
          return;
        }
        setError(null);
        setData((json.data ?? null) as T | null);
      })
      .catch(() => {
        if (alive) setError("Could not load. Check your connection.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [url, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, error, loading, reload };
}

/** Today in Nairobi as YYYY-MM-DD (for date inputs). */
export function todayEat(offsetDays = 0): string {
  const date = new Date(Date.now() + 3 * 3_600_000 + offsetDays * 86_400_000);
  return date.toISOString().slice(0, 10);
}
