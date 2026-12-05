"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { isUserFacingError } from "@/lib/public-error";
import type { InvoiceMarkPaidInput } from "@/lib/schemas";
import type { Invoice } from "@/types/invoicing";

export interface MyInvoiceFilters {
  status?: string;
  period?: string;
}

/** Result of initiating a Paystack checkout (`POST .../pay-initiate`). */
export interface PayInitiateResult {
  paymentId: string;
  reference: string;
  authorizationUrl: string;
  expiresAt: string;
}

/** Result of initiating an M-Pesa STK push (`POST .../pay-mpesa`). */
export interface MpesaInitiateResult {
  paymentId: string;
  reference: string;
  expiresAt: string;
  status: string;
  customerMessage?: string;
}

/** Serialized payment ledger row as returned by the tenant status route. */
export interface PaymentStatusResult {
  payment: {
    _id: string;
    provider: string;
    providerReference: string;
    invoiceId: string;
    amountMinor: number;
    currency: string;
    status: string;
    channel?: string;
    paidAt?: string;
    initiatedAt: string;
    expiresAt: string;
  };
  invoice: Invoice | null;
}

export function useMyInvoices(filters?: MyInvoiceFilters) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const query = useMemo(() => {
    const params = new URLSearchParams({ limit: "100" });
    if (filters?.status) params.set("status", filters.status);
    if (filters?.period) params.set("period", filters.period);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [filters?.period, filters?.status]);

  useEffect(() => {
    let cancelled = false;
    void reload;
    const fetchInvoices = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/v1/tenant/me/invoices${query}`);
        const json = await res.json();
        if (cancelled) return;
        if (res.ok) {
          setInvoices(json.data);
          setError(null);
        } else {
          setError(json.error || "Failed to fetch invoices");
        }
      } catch (err) {
        if (!cancelled) setError(isUserFacingError(err) ? err.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void fetchInvoices();
    return () => {
      cancelled = true;
    };
  }, [query, reload]);

  const refetch = useCallback(() => setReload((n) => n + 1), []);

  return { invoices, loading, error, refetch };
}

export function useMyInvoiceMutations() {
  const [pending, setPending] = useState(false);

  const markOwnPaid = async (id: string, input: InvoiceMarkPaidInput = {}): Promise<Invoice> => {
    setPending(true);
    try {
      const res = await fetch(`/api/v1/tenant/me/invoices/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to mark invoice as paid");
      }
      return json.data as Invoice;
    } finally {
      setPending(false);
    }
  };

  const initiatePay = async (id: string): Promise<PayInitiateResult> => {
    setPending(true);
    try {
      const res = await fetch(`/api/v1/tenant/me/invoices/${id}/pay-initiate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Could not start online payment");
      }
      const data = json.data as PayInitiateResult;
      // Server-side redirect to the hosted Paystack checkout.
      window.location.assign(data.authorizationUrl);
      return data;
    } finally {
      setPending(false);
    }
  };

  const checkPaymentReference = async (reference: string): Promise<PaymentStatusResult> => {
    setPending(true);
    try {
      const res = await fetch(
        `/api/v1/tenant/me/payments/status?reference=${encodeURIComponent(reference)}`,
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Could not verify payment");
      }
      return json.data as PaymentStatusResult;
    } finally {
      setPending(false);
    }
  };

  const initiateMpesa = async (id: string, phone: string): Promise<MpesaInitiateResult> => {
    setPending(true);
    try {
      const res = await fetch(`/api/v1/tenant/me/invoices/${id}/pay-mpesa`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Could not start M-Pesa payment");
      }
      return json.data as MpesaInitiateResult;
    } finally {
      setPending(false);
    }
  };

  return { markOwnPaid, initiatePay, initiateMpesa, checkPaymentReference, pending };
}
