"use client";

import { useCallback, useEffect, useState } from "react";
import { isUserFacingError } from "@/lib/public-error";
import { onTeamChange } from "@/lib/team-events";

export interface CustodianRow {
  id: string;
  name: string;
  email?: string;
  phone: string;
  managedByOwnerId: string;
  privileges: string[];
}

export function useCustodians(ownerId?: string, forPropertyAssignment = false, enabled = true) {
  const [custodians, setCustodians] = useState<CustodianRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setCustodians([]);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    void reload;
    const fetchCustodians = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (ownerId) params.set("ownerId", ownerId);
        if (forPropertyAssignment) params.set("forPropertyAssignment", "true");
        const queryString = params.toString();
        const query = queryString ? `?${queryString}` : "";
        const res = await fetch(`/api/v1/custodians${query}`);
        const json = await res.json();
        if (cancelled) return;
        if (res.ok) {
          setCustodians(json.data);
          setError(null);
        } else {
          setError(json.error || "Failed to fetch custodians");
        }
      } catch (err) {
        if (!cancelled) setError(isUserFacingError(err) ? err.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchCustodians();
    return () => {
      cancelled = true;
    };
  }, [enabled, forPropertyAssignment, ownerId, reload]);

  const refetch = useCallback(() => setReload((n) => n + 1), []);
  // New members (and accepted requests) show up without reloading the page.
  useEffect(() => onTeamChange(refetch), [refetch]);

  return { custodians, loading, error, refetch };
}

export interface CustodianInviteInput {
  email?: string;
  name?: string;
  phone?: string;
  ownerId?: string;
}

export interface CustodianInviteResult {
  member: CustodianRow;
  linked?: boolean;
  /** A team request was sent to an existing account (it joins once accepted). */
  requested?: boolean;
  /** One-time password for a phone-only account. */
  temporaryPassword?: string;
}

export function useCustodianMutations() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inviteCustodian = async (input: CustodianInviteInput): Promise<CustodianInviteResult> => {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/custodians", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = await res.json();
      if (!res.ok) {
        const message = json.error || "Failed to invite custodian";
        setError(message);
        throw new Error(message);
      }
      return {
        member: json.data as CustodianRow,
        linked: json.linked === true,
        requested: json.requested === true,
        temporaryPassword: typeof json.password === "string" ? json.password : undefined,
      };
    } finally {
      setPending(false);
    }
  };

  const updateCustodianPrivileges = async (
    id: string,
    privileges: string[],
  ): Promise<CustodianRow> => {
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/custodians/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privileges }),
      });
      const json = await res.json();
      if (!res.ok) {
        const message = json.error || "Failed to update custodian privileges";
        setError(message);
        throw new Error(message);
      }
      return json.data as CustodianRow;
    } finally {
      setPending(false);
    }
  };

  const revokeCustodian = async (id: string): Promise<void> => {
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/custodians/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        const message = json.error || "Failed to revoke custodian";
        setError(message);
        throw new Error(message);
      }
    } finally {
      setPending(false);
    }
  };

  return {
    inviteCustodian,
    updateCustodianPrivileges,
    revokeCustodian,
    pending,
    error,
  };
}
