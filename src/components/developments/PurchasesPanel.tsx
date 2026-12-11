"use client";

import { Building } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Instalment } from "@/components/developments/DevelopmentsPanel";
import { RESERVATION_WORD } from "@/components/developments/ProjectCard";
import { ClaimPurchase, PurchaseExtras } from "@/components/developments/PurchaseExtras";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, formatKES } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

interface Purchase {
  id: string;
  developmentId: string;
  projectName: string;
  location: string;
  expectedCompletion: string | null;
  unitName: string;
  status: string;
  price: number;
  depositAmount: number;
  closeReason: string;
  instalments: Instalment[];
  updates: { id: string; title: string; body: string; createdAt: string | null }[];
}

/**
 * A buyer's homes in new developments (decision 2026-12-03): the reservation,
 * the payment plan with what is paid and due, and the developer's news.
 */
export function PurchasesPanel() {
  const t = useT();
  const [rows, setRows] = useState<Purchase[] | null>(null);

  const load = useCallback(() => {
    fetch("/api/v1/purchases", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((json) => setRows(Array.isArray(json.data) ? json.data : []))
      .catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  if (!rows) {
    return (
      <p className="text-sm text-muted-foreground">
        <T>{"Loading…"}</T>
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="space-y-4">
        <ClaimPurchase onClaimed={load} />
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
          <Building className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 text-sm text-muted-foreground">
            <T>{"You have not reserved a home in a new development yet."}</T>
          </p>
          <Button asChild className="mt-5 rounded-full">
            <Link href="/marketplace">
              <T>{"See new developments"}</T>
            </Link>
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <ClaimPurchase onClaimed={load} />
      <ul className="space-y-6">
        {rows.map((p) => {
          const paid = p.instalments.reduce((sum, i) => sum + i.paidAmount, 0);
          const owing = p.instalments.reduce(
            (sum, i) => sum + Math.max(0, i.amount - i.paidAmount),
            0,
          );
          const next = p.instalments.find((i) => i.amount - i.paidAmount > 0);
          return (
            <li key={p.id} className="rounded-2xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link
                    href={`/marketplace/developments/${p.developmentId}`}
                    className="font-display text-lg font-semibold hover:underline"
                  >
                    {p.projectName}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {p.unitName} · {formatKES(p.price)}
                  </p>
                </div>
                <Badge variant="outline" className="rounded-full">
                  <T>{RESERVATION_WORD[p.status] ?? p.status}</T>
                </Badge>
              </div>
              {p.closeReason && (p.status === "declined" || p.status === "cancelled") ? (
                <p className="mt-2 text-sm text-muted-foreground">{p.closeReason}</p>
              ) : null}
              {p.status === "requested" && (
                <p className="mt-2 text-sm text-muted-foreground">
                  <T>{"Waiting for the developer to confirm your reservation and the deposit."}</T>
                </p>
              )}
              {p.instalments.length > 0 && (
                <div className="mt-4 space-y-2 text-sm">
                  <p>
                    {t("Paid {paid} · Still to pay {owing}", {
                      paid: formatKES(paid),
                      owing: formatKES(owing),
                    })}
                  </p>
                  {paid + owing > 0 && (
                    <div
                      role="progressbar"
                      aria-label={t("Paid so far")}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round((paid / (paid + owing)) * 100)}
                      className="h-2 overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.min(100, (paid / (paid + owing)) * 100)}%` }}
                      />
                    </div>
                  )}
                  {next?.dueDate ? (
                    <p className="font-medium">
                      {t("Next: {amount} by {date}", {
                        amount: formatKES(next.amount - next.paidAmount),
                        date: formatDate(next.dueDate),
                      })}
                    </p>
                  ) : null}
                  <ul className="divide-y divide-border rounded-xl border border-border">
                    {p.instalments.map((i) => (
                      <li key={i.number} className="flex flex-wrap justify-between gap-2 p-2">
                        <span>
                          {i.number === 0
                            ? t("Deposit")
                            : t("Instalment {n}", { n: String(i.number) })}{" "}
                          · {i.dueDate ? formatDate(i.dueDate) : ""}
                        </span>
                        <span className="tabular-nums">
                          {formatKES(i.paidAmount)} / {formatKES(i.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-muted-foreground">
                    <T>
                      {
                        "Pay the developer directly and keep your reference; they record it here. Custodian Homes does not take payments for homes."
                      }
                    </T>
                  </p>
                </div>
              )}
              {p.updates.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-sm font-medium">
                    <T>{"Progress"}</T>
                  </h3>
                  <ul className="mt-2 space-y-2">
                    {p.updates.slice(0, 5).map((u) => (
                      <li key={u.id} className="rounded-xl bg-muted/40 p-3 text-sm">
                        <p className="font-medium">{u.title}</p>
                        {u.body ? <p className="mt-1 text-muted-foreground">{u.body}</p> : null}
                        <p className="mt-1 text-xs text-muted-foreground">
                          {u.createdAt ? formatDate(u.createdAt) : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(p.status === "confirmed" || p.status === "sold") && <PurchaseExtras id={p.id} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
