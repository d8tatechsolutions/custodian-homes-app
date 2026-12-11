import { roundFor } from "@/lib/currency";

/** Shared bits for the homes-for-sale screens (owner, broker, system admin). */

export const SALE_STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  submitted: "Under review",
  approved: "On the Marketplace",
  rejected: "Not approved",
  expired: "Lapsed",
  withdrawn: "Withdrawn",
  sold: "Sold",
};

export const SALE_STATUS_TONE: Record<string, "default" | "secondary" | "outline" | "destructive"> =
  {
    draft: "outline",
    submitted: "secondary",
    approved: "default",
    rejected: "destructive",
    expired: "outline",
    withdrawn: "outline",
    sold: "secondary",
  };

export const REQUEST_STATUS_LABEL: Record<string, string> = {
  pending: "Waiting for the owner",
  countered: "Waiting for the broker",
  accepted: "Accepted",
  rejected: "Not accepted",
  withdrawn: "Withdrawn",
  expired: "Lapsed",
};

export const COMMISSION_STATUS_LABEL: Record<string, string> = {
  owed: "Owed",
  paid: "Marked paid",
  confirmed: "Paid and confirmed",
  disputed: "Disputed",
  cancelled: "Cancelled",
};

export const ENQUIRY_STATUS_LABEL: Record<string, string> = {
  new: "New",
  contacted: "Contacted",
  closed: "Closed",
};

/** "3" or "2.5" (percent) → basis points; NaN when not a usable rate. */
export function percentToBps(value: string): number {
  const n = Number(value.replace(",", ".").trim());
  if (!Number.isFinite(n) || n <= 0 || n > 100) return Number.NaN;
  return Math.round(n * 100);
}

/** Basis points → "3%" / "2.5%". */
export function bpsLabel(bps: number): string {
  const value = (bps ?? 0) / 100;
  return `${Number(value.toFixed(2))}%`;
}

/** Commission in the listing's currency (mirrors the server's rounding). */
export function commissionFor(price: number, bps: number, currency?: string): number {
  if (!Number.isFinite(price) || !Number.isFinite(bps) || price <= 0 || bps <= 0) return 0;
  return roundFor(currency, (price * bps) / 10000);
}

/** JSON request that throws the server's message on failure. */
export async function saleFetch<T = unknown>(
  url: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || "Something went wrong");
  return json as T;
}
