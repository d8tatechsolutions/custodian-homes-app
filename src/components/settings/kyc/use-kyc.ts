"use client";

import { useCallback, useEffect, useState } from "react";

/** What `GET /api/v1/users/me/kyc` returns (see `lib/kyc-service`). */
export interface KycData {
  role: string;
  idNumber: { value: string; needed: boolean; locked: boolean };
  email: { address: string; confirmed: boolean; confirmedAt: string | null };
  phone: { number: string; confirmed: false };
  documents: { status: string } | null;
  business: { status: string } | null;
}

/** The signed-in account's KYC details; `error` when they can't be loaded. */
export function useKyc() {
  const [data, setData] = useState<KycData | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/users/me/kyc", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.data) {
        setError(true);
        return;
      }
      setError(false);
      setData(json.data as KycData);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, reload: load, setData };
}

/** Owner accounts' verification status, in words. */
export const DOCUMENT_STATUS_LABELS: Record<string, string> = {
  none: "Not sent",
  pending: "Being checked",
  verified: "Verified",
  rejected: "Not approved",
};

/** Brokers' business profile status, in words. */
export const BUSINESS_STATUS_LABELS: Record<string, string> = {
  none: "Not set up",
  pending: "Being checked",
  verified: "Verified",
  rejected: "Not approved",
  suspended: "Suspended",
};

export type Tone = "good" | "waiting" | "todo" | "muted";

export function documentTone(status: string): Tone {
  if (status === "verified") return "good";
  if (status === "pending") return "waiting";
  return "todo";
}
