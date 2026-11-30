"use client";

import { useEffect, useState } from "react";

export interface UnitStatusCounts {
  total: number;
  available: number;
  occupied: number;
  maintenance: number;
}

export interface UnitSummary extends UnitStatusCounts {
  byProperty: Record<string, UnitStatusCounts>;
}

const EMPTY: UnitSummary = { total: 0, available: 0, occupied: 0, maintenance: 0, byProperty: {} };

/**
 * Exact unit counts by status over every unit the signed-in person may see
 * (`GET /api/v1/units?summary=1`), in total and per property. Dashboards use it
 * instead of counting properties, so "Vacant" means vacant units.
 */
export function useUnitSummary({ enabled = true }: { enabled?: boolean } = {}) {
  const [summary, setSummary] = useState<UnitSummary>(EMPTY);
  const [loading, setLoading] = useState(enabled);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    fetch("/api/v1/units?summary=1")
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as { data?: UnitSummary };
        if (!cancelled && json.data && typeof json.data.total === "number") {
          setSummary({ ...EMPTY, ...json.data, byProperty: json.data.byProperty ?? {} });
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { ...summary, loading };
}
