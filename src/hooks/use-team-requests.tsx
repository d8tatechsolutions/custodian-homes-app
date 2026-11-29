"use client";

import { useCallback, useEffect, useState } from "react";
import { announceTeamChange, onTeamChange } from "@/lib/team-events";

export interface SentTeamRequest {
  id: string;
  role: "caretaker" | "custodian";
  name: string;
  email: string;
  phone: string;
  createdAt: string | null;
}

export interface ReceivedTeamRequest {
  id: string;
  role: "caretaker" | "custodian";
  ownerName: string;
  createdAt: string | null;
}

async function readError(res: Response, fallback: string): Promise<string> {
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  return json.error || fallback;
}

function useTeamRequestList<T>(view: "sent" | "received", enabled: boolean, ownerId?: string) {
  const [requests, setRequests] = useState<T[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setRequests([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    void reload;
    (async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ view });
        if (ownerId) params.set("ownerId", ownerId);
        const res = await fetch(`/api/v1/team-requests?${params.toString()}`);
        if (cancelled) return;
        if (!res.ok) {
          setError(await readError(res, "Could not load team requests"));
          return;
        }
        const json = (await res.json()) as { data?: T[] };
        if (!cancelled) {
          setRequests(json.data ?? []);
          setError(null);
        }
      } catch {
        if (!cancelled) setError("Could not load team requests");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, ownerId, reload, view]);

  const refetch = useCallback(() => setReload((n) => n + 1), []);
  useEffect(() => onTeamChange(refetch), [refetch]);

  return { requests, loading, error, refetch };
}

/** Requests the owner's side sent that are still waiting for an answer. */
export function useSentTeamRequests(enabled = true, ownerId?: string) {
  const list = useTeamRequestList<SentTeamRequest>("sent", enabled, ownerId);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const cancel = async (id: string) => {
    setPendingId(id);
    try {
      const res = await fetch(`/api/v1/team-requests/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res, "Could not cancel the request"));
      announceTeamChange();
    } finally {
      setPendingId(null);
    }
  };

  return { ...list, cancel, pendingId };
}

/** Requests sent to me (caretakers, agents and custodians). */
export function useReceivedTeamRequests(enabled = true) {
  const list = useTeamRequestList<ReceivedTeamRequest>("received", enabled);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const answer = async (id: string, action: "accept" | "decline") => {
    setPendingId(id);
    try {
      const res = await fetch(`/api/v1/team-requests/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw new Error(await readError(res, "Could not answer the request"));
      announceTeamChange();
    } finally {
      setPendingId(null);
    }
  };

  return { ...list, answer, pendingId };
}
