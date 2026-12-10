"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { announceTeamChange, onTeamChange } from "@/lib/team-events";

async function readError(res: Response, fallback: string): Promise<string> {
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  return json.error || fallback;
}

/** One owner's team the signed-in person is on, and their assigned properties there. */
export interface MyTeamPlace {
  id: string;
  name: string;
  propertyIds: string[];
  /** The switches this owner gave the person. */
  privileges?: string[];
}

export interface MyTeam {
  ownerName: string;
  /** Every team: an agent may be on several owners' teams (decision 2026-12-10). */
  teams: MyTeamPlace[];
}

// Components that ask at the same moment share one request; a later mount
// asks again, so the answer never outlives the page (or the account) it was for.
let cached: Promise<MyTeam | null> | null = null;

function loadTeam(): Promise<MyTeam | null> {
  cached ??= fetch("/api/v1/team")
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: Partial<MyTeam> | null };
      const data = json.data;
      if (!data) return null;
      return { ownerName: data.ownerName ?? "", teams: data.teams ?? [] };
    })
    .catch(() => null)
    .finally(() => {
      cached = null;
    });
  return cached;
}

/** The teams the signed-in caretaker, agent or custodian is on, and leaving one. */
export function useMyTeam(enabled = true) {
  const [team, setTeam] = useState<MyTeam | null>(null);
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
    loadTeam()
      .then((data) => {
        if (!cancelled) setTeam(data);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, reload]);

  const refetch = useCallback(() => {
    cached = null;
    setReload((n) => n + 1);
  }, []);
  useEffect(() => onTeamChange(refetch), [refetch]);

  /** Leaves one team; an agent on several teams names the owner. */
  const leave = async (ownerId?: string) => {
    setLeaving(true);
    try {
      const res = await fetch("/api/v1/team/leave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ownerId ? { ownerId } : {}),
      });
      if (!res.ok) throw new Error(await readError(res, "Could not leave the team"));
      cached = null;
      announceTeamChange();
    } finally {
      setLeaving(false);
    }
  };

  return { team, loading, leave, leaving };
}

/**
 * For an agent on several owners' teams: which owner each assigned property
 * belongs to, so lists can label items and filter by owner. `several` is false
 * for everyone on one team (or none), and labels stay hidden.
 */
export function useTeamOwners(enabled = true) {
  const { team } = useMyTeam(enabled);
  return useMemo(() => {
    const teams = team?.teams ?? [];
    const byProperty = new Map<string, MyTeamPlace>();
    for (const place of teams) {
      for (const propertyId of place.propertyIds) {
        if (!byProperty.has(propertyId)) byProperty.set(propertyId, place);
      }
    }
    return {
      several: teams.length > 1,
      teams,
      ownerOf: (propertyId: string | undefined | null) =>
        propertyId ? (byProperty.get(propertyId) ?? null) : null,
    };
  }, [team]);
}

/** Owners (and custodians who assign privileges) remove someone from the team. */
export async function removeTeamMember(userId: string): Promise<void> {
  const res = await fetch(`/api/v1/team/members/${userId}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await readError(res, "Could not remove the team member"));
  announceTeamChange();
}
