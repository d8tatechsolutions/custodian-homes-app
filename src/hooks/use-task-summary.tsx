"use client";

import { useEffect, useState } from "react";

export interface TaskSummary {
  total: number;
  byStatus: Record<string, number>;
}

const EMPTY: TaskSummary = { total: 0, byStatus: {} };

/**
 * Exact task totals by status over everything the signed-in person may see
 * (`GET /api/v1/tasks?summary=1`). Reports use this instead of counting one
 * page of the task list, which stopped at 100. Pass `enabled: false` when the
 * person may not see tasks, so nothing is requested.
 */
export function useTaskSummary({ enabled = true }: { enabled?: boolean } = {}) {
  const [summary, setSummary] = useState<TaskSummary>(EMPTY);
  const [loading, setLoading] = useState(enabled);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    fetch("/api/v1/tasks?summary=1")
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as { data?: TaskSummary };
        if (!cancelled && json.data) setSummary(json.data);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const count = (status: string) => summary.byStatus[status] ?? 0;
  const done = count("done");
  const cancelled = count("cancelled");
  return {
    loading,
    total: summary.total,
    done,
    open: count("open"),
    inProgress: count("in-progress"),
    /** Everything not finished (cancelled tasks are neither done nor pending). */
    pending: summary.total - done - cancelled,
  };
}
