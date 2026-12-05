"use client";

import { useCallback, useEffect, useState } from "react";
import type { LeadStatus } from "@/lib/domain-enums";
import { isUserFacingError } from "@/lib/public-error";

export interface Lead {
  _id: string;
  name: string;
  phone: string;
  email: string;
  propertyId: string;
  status: LeadStatus;
  source: string;
  notes: string;
  createdAt: string;
  convertedTenantId?: string;
}

export interface NewLead {
  name: string;
  phone: string;
  email?: string;
  propertyId?: string;
  source?: string;
  notes?: string;
}

/** The status a lead may move to next (the server enforces the same order). */
export const NEXT_LEAD_STATUSES: Record<LeadStatus, LeadStatus[]> = {
  new: ["contacted"],
  contacted: ["approved", "rejected"],
  approved: ["converted"],
  rejected: [],
  converted: [],
};

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  approved: "Approved",
  rejected: "Rejected",
  converted: "Converted to tenant",
};

async function readError(res: Response, fallback: string): Promise<string> {
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  return json.error || fallback;
}

/** Leads the signed-in owner, custodian or system admin may see (newest first). */
export function useLeads() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void reload;
    setLoading(true);
    fetch("/api/v1/leads?limit=100")
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { data?: Lead[]; error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error || "Could not load leads");
          return;
        }
        setLeads(json.data ?? []);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(isUserFacingError(err) ? err.message : "Network error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const refetch = useCallback(() => setReload((n) => n + 1), []);
  return { leads, loading, error, refetch };
}

export function useLeadMutations() {
  const [pending, setPending] = useState(false);

  const createLead = async (input: NewLead): Promise<Lead> => {
    setPending(true);
    try {
      const res = await fetch("/api/v1/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(await readError(res, "Could not add the lead"));
      return ((await res.json()) as { data: Lead }).data;
    } finally {
      setPending(false);
    }
  };

  const moveLead = async (id: string, status: LeadStatus): Promise<Lead> => {
    setPending(true);
    try {
      const res = await fetch(`/api/v1/leads/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(await readError(res, "Could not update the lead"));
      return ((await res.json()) as { data: Lead }).data;
    } finally {
      setPending(false);
    }
  };

  return { createLead, moveLead, pending };
}
