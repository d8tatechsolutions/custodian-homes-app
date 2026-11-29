"use client";

import { useCallback, useEffect, useState } from "react";
import { announceTeamChange, onTeamChange } from "@/lib/team-events";

async function readError(res: Response, fallback: string): Promise<string> {
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  return json.error || fallback;
}

/** The team the signed-in caretaker, agent or custodian is on, and leaving it. */
export function useMyTeam(enabled = true) {
  const [team, setTeam] = useState<{ ownerName: string } | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [reload, setReload] = useState(0);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    void reload;
    fetch("/api/v1/team")
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as { data?: { ownerName: string } | null };
        if (!cancelled) setTeam(json.data ?? null);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, reload]);

  const refetch = useCallback(() => setReload((n) => n + 1), []);
  useEffect(() => onTeamChange(refetch), [refetch]);

  const leave = async () => {
    setLeaving(true);
    try {
      const res = await fetch("/api/v1/team/leave", { method: "POST" });
      if (!res.ok) throw new Error(await readError(res, "Could not leave the team"));
      announceTeamChange();
    } finally {
      setLeaving(false);
    }
  };

  return { team, loading, leave, leaving };
}

/** Owners (and custodians who assign privileges) remove someone from the team. */
export async function removeTeamMember(userId: string): Promise<void> {
  const res = await fetch(`/api/v1/team/members/${userId}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await readError(res, "Could not remove the team member"));
  announceTeamChange();
}
