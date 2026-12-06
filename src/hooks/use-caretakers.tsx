"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { onTeamChange } from "@/lib/team-events";

export interface CaretakerRow {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  managedByOwnerId: string;
  privileges: string[];
  propertyCount: number;
  /** "agent" when the owner marked this caretaker as their managing agent. */
  staffTitle?: string;
}

export interface CaretakerInviteInput {
  email?: string;
  name?: string;
  phone?: string;
  ownerId?: string;
  privileges?: string[];
}

export interface CaretakerInviteResult {
  member: CaretakerRow;
  linked?: boolean;
  /** A team request was sent to an existing account (it joins once accepted). */
  requested?: boolean;
  /** One-time password for a phone-only account. */
  temporaryPassword?: string;
  emailSent?: boolean;
  warning?: string;
}

export function useCaretakers(ownerId?: string, enabled = true, forPropertyAssignment = false) {
  const [caretakers, setCaretakers] = useState<CaretakerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setCaretakers([]);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    void reload;
    const fetchCaretakers = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (ownerId) params.set("ownerId", ownerId);
        if (forPropertyAssignment) params.set("forPropertyAssignment", "true");
        const queryString = params.toString();
        const query = queryString ? `?${queryString}` : "";
        const res = await fetch(`/api/v1/caretakers${query}`);
        const json = await res.json();
        if (cancelled) return;
        if (res.ok) {
          setCaretakers(json.data ?? []);
          setError(null);
        } else {
          setError(json.error || "Failed to fetch caretakers");
        }
      } catch (err) {
        if (!cancelled) setError(isUserFacingError(err) ? err.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchCaretakers();
    return () => {
      cancelled = true;
    };
  }, [enabled, forPropertyAssignment, ownerId, reload]);

  const refetch = useCallback(() => setReload((n) => n + 1), []);
  // New members (and accepted requests) show up without reloading the page.
  useEffect(() => onTeamChange(refetch), [refetch]);

  return { caretakers, loading, error, refetch };
}

export function useCaretakerMutations() {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inviteCaretaker = async (input: CaretakerInviteInput): Promise<CaretakerInviteResult> => {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/caretakers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = await res.json();
      if (!res.ok) {
        const message = json.error || "Failed to invite caretaker";
        setError(message);
        throw new Error(message);
      }
      if (json.emailSent === false) {
        toast.warning(t("Account created, but the invite email failed — contact support."));
      }
      return {
        member: json.data as CaretakerRow,
        linked: json.linked === true,
        requested: json.requested === true,
        temporaryPassword: typeof json.password === "string" ? json.password : undefined,
        emailSent: typeof json.emailSent === "boolean" ? json.emailSent : undefined,
        warning: typeof json.warning === "string" ? json.warning : undefined,
      };
    } finally {
      setPending(false);
    }
  };

  return { inviteCaretaker, pending, error };
}

export function useUpdateCaretakerPrivileges() {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const updatePrivileges = async (id: string, privileges: string[]): Promise<CaretakerRow> => {
    setPendingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/caretakers/${id}/privileges`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privileges }),
      });
      const json = await res.json();
      if (!res.ok) {
        const message = json.error || "Failed to update privileges";
        setError(message);
        throw new Error(message);
      }
      return json.data as CaretakerRow;
    } finally {
      setPendingId(null);
    }
  };

  return { updatePrivileges, pendingId, error };
}

export function useUpdateCaretakerTitle() {
  const [pendingId, setPendingId] = useState<string | null>(null);

  const setAgent = async (id: string, agent: boolean): Promise<string> => {
    setPendingId(id);
    try {
      const res = await fetch(`/api/v1/caretakers/${id}/title`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agent }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to update title");
      return String(json.data?.staffTitle ?? "");
    } finally {
      setPendingId(null);
    }
  };

  return { setAgent, pendingId };
}
