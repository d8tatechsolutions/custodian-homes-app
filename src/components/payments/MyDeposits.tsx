"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import {
  DEDUCTION_WORD,
  DEPOSIT_STATUS_WORD,
  type DepositView,
} from "@/components/tenants/TenantDepositDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

/**
 * The tenant's deposits (decisions DEP-1..DEP-3): what was paid, any
 * deductions with their photos, and disputing them within 7 days. Hidden when
 * there are none.
 */
export function MyDeposits() {
  const t = useT();
  const [rows, setRows] = useState<DepositView[]>([]);
  const [disputing, setDisputing] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/v1/tenant/me/deposits", { cache: "no-store" }).catch(() => null);
    const json = res?.ok ? await res.json().catch(() => ({})) : {};
    setRows(Array.isArray(json.data) ? json.data : []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (rows.length === 0) return null;

  const dispute = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/tenant/me/deposits/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not send the dispute");
      toast.success(t("Dispute sent. The owner or manager will decide."));
      setDisputing("");
      setReason("");
      await load();
    } catch (err) {
      toast.error(t("Could not send the dispute"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-8 space-y-3" aria-labelledby="my-deposits">
      <h2 id="my-deposits" className="font-display text-xl font-semibold">
        <T>{"Deposit"}</T>
      </h2>
      {rows.map((d) => {
        const canDispute =
          d.status === "proposed" && d.disputeUntil && new Date(d.disputeUntil) > new Date();
        return (
          <div
            key={d.id}
            className="space-y-3 rounded-2xl border border-border bg-card p-4 text-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium tabular-nums">
                {t("Paid {paid} of {amount}", {
                  paid: formatMoney(d.paidAmount, d.currency),
                  amount: formatMoney(d.amount, d.currency),
                })}
              </span>
              <Badge variant="outline" className="rounded-full">
                <T>{DEPOSIT_STATUS_WORD[d.status]}</T>
              </Badge>
            </div>
            {d.deductions.length > 0 && (
              <ul className="space-y-2">
                {d.deductions.map((x, i) => (
                  <li key={`${x.kind}-${i}`} className="rounded-lg bg-muted/40 p-2">
                    <div className="flex justify-between gap-2">
                      <span>
                        <T>{DEDUCTION_WORD[x.kind] ?? x.kind}</T>: {x.description}
                      </span>
                      <span className="tabular-nums">{formatMoney(x.amount, d.currency)}</span>
                    </div>
                    {x.photos.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-2">
                        {x.photos.map((photo, j) => (
                          <a
                            key={photo}
                            href={photo}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="text-xs text-primary underline"
                          >
                            {t("Photo {n}", { n: String(j + 1) })}
                          </a>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {d.status === "proposed" && d.disputeUntil ? (
              <p className="text-xs text-muted-foreground">
                {t("You can dispute these deductions until {date}.", {
                  date: formatDate(d.disputeUntil),
                })}
              </p>
            ) : null}
            {d.status === "settled" ? (
              <p className="text-xs text-muted-foreground">
                {t("Unpaid rent covered {debt}. Refunded {refund}.", {
                  debt: formatMoney(d.debtCovered, d.currency),
                  refund: formatMoney(d.refundedAmount, d.currency),
                })}
              </p>
            ) : null}
            {canDispute &&
              (disputing === d.id ? (
                <div className="space-y-2">
                  <Textarea
                    value={reason}
                    maxLength={1000}
                    placeholder={t("What do you disagree with?")}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                    <Button
                      variant="outline"
                      className="rounded-full"
                      onClick={() => setDisputing("")}
                    >
                      <T>{"Back"}</T>
                    </Button>
                    <Button
                      className="rounded-full"
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => void dispute(d.id)}
                    >
                      <T>{"Send dispute"}</T>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex justify-end">
                  <Button
                    variant="outline"
                    className="rounded-full"
                    onClick={() => setDisputing(d.id)}
                  >
                    <T>{"Dispute deductions"}</T>
                  </Button>
                </div>
              ))}
          </div>
        );
      })}
    </section>
  );
}
