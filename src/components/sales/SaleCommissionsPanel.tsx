"use client";

import { Calculator, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney, inCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { bpsLabel, COMMISSION_STATUS_LABEL, saleFetch } from "./sale-ui";

interface CommissionRow {
  _id: string;
  title: string;
  finalPrice: number;
  rateBps: number;
  amount: number;
  currency?: string;
  status: string;
  paidMarkedAt: string | null;
  paidNote: string;
  confirmedAt: string | null;
  disputedAt: string | null;
  disputeReason: string;
  resolvedAt: string | null;
  resolutionNote: string;
  createdAt: string | null;
  brokerName: string;
  ownerName: string;
}

type Side = "owner" | "broker" | "system-admin";
type Step = { kind: "mark_paid" | "dispute" | "resolve"; row: CommissionRow } | null;

/**
 * Brokers' commission on sales. Nothing is paid through the platform: the
 * owner pays the broker and marks it paid, the broker confirms or disputes,
 * the system admin settles a dispute.
 */
export function SaleCommissionsPanel({
  side,
  onlyDisputed = false,
}: {
  side: Side;
  onlyDisputed?: boolean;
}) {
  const t = useT();
  const [rows, setRows] = useState<CommissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<Step>(null);
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const [outcome, setOutcome] = useState<"owed" | "cancelled">("owed");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const j = await saleFetch<{ data: CommissionRow[] }>(
        `/api/v1/sale-commissions${onlyDisputed ? "?status=disputed" : ""}`,
      );
      setRows(j.data ?? []);
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not load commissions"));
    } finally {
      setLoading(false);
    }
  }, [t, onlyDisputed]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (row: CommissionRow, body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await saleFetch(`/api/v1/sale-commissions/${row._id}`, { method: "POST", body });
      toast.success(t(done));
      setStep(null);
      await load();
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not update the commission"));
    } finally {
      setBusy(false);
    }
  };

  const open = (kind: NonNullable<Step>["kind"], row: CommissionRow) => {
    setText("");
    setAmount(String(row.amount));
    setOutcome("owed");
    setStep({ kind, row });
  };

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading…"}</T>
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Calculator}
        title={t(onlyDisputed ? "No disputed sale commissions" : "No sale commissions yet")}
        description={t(
          side === "owner"
            ? "When a home sells to a buyer your broker brought, the commission shows here."
            : side === "broker"
              ? "When a home you're selling is sold to your buyer, your commission shows here."
              : "Disputes between owners and brokers about a sale commission show here.",
        )}
      />
    );
  }

  const amountValue = Number(amount);
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <article key={r._id} className="rounded-2xl border border-border bg-card p-4 shadow-soft">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="break-words font-medium">{r.title}</p>
              <p className="text-sm text-muted-foreground">
                {side === "broker"
                  ? t("Sold for {price}", { price: formatMoney(r.finalPrice, r.currency) })
                  : [
                      side === "system-admin" && r.ownerName
                        ? t("Owner: {name}", { name: r.ownerName })
                        : "",
                      r.brokerName ? t("Broker: {name}", { name: r.brokerName }) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </p>
            </div>
            <Badge
              variant={
                r.status === "disputed"
                  ? "destructive"
                  : r.status === "owed"
                    ? "default"
                    : "outline"
              }
              className="whitespace-nowrap"
            >
              {t(COMMISSION_STATUS_LABEL[r.status] ?? r.status)}
            </Badge>
          </div>
          <p className="mt-2 text-lg font-semibold">{formatMoney(r.amount, r.currency)}</p>
          <p className="text-xs text-muted-foreground">
            {t("{rate} of the final sale price of {price}", {
              rate: bpsLabel(r.rateBps),
              price: formatMoney(r.finalPrice, r.currency),
            })}
          </p>
          {r.paidMarkedAt ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {t("Marked paid on {date}", { date: formatDate(r.paidMarkedAt) })}
              {r.paidNote ? ` · ${r.paidNote}` : ""}
            </p>
          ) : null}
          {r.disputeReason && r.status === "disputed" ? (
            <p className="mt-2 break-words rounded-lg bg-destructive/10 p-2 text-sm">
              {t("Disputed: {reason}", { reason: r.disputeReason })}
            </p>
          ) : null}
          {r.resolutionNote ? (
            <p className="mt-2 break-words text-sm text-muted-foreground">
              {t("Settled by Custodian Homes: {note}", { note: r.resolutionNote })}
            </p>
          ) : null}
          {side === "owner" && r.status === "disputed" ? (
            <p className="mt-2 text-sm text-muted-foreground">
              <T>{"Custodian Homes is looking into this and will contact you both."}</T>
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {side === "owner" && r.status === "owed" ? (
              <Button size="sm" onClick={() => open("mark_paid", r)}>
                <T>{"Mark paid"}</T>
              </Button>
            ) : null}
            {side === "broker" && r.status === "paid" ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => send(r, { action: "confirm" }, "Payment confirmed")}
              >
                <T>{"Confirm I was paid"}</T>
              </Button>
            ) : null}
            {side === "broker" && (r.status === "owed" || r.status === "paid") ? (
              <Button size="sm" variant="outline" onClick={() => open("dispute", r)}>
                <T>{"Dispute"}</T>
              </Button>
            ) : null}
            {side === "system-admin" && r.status === "disputed" ? (
              <Button size="sm" onClick={() => open("resolve", r)}>
                <T>{"Settle the dispute"}</T>
              </Button>
            ) : null}
          </div>
        </article>
      ))}

      <Dialog open={Boolean(step)} onOpenChange={(o) => !o && setStep(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>
                {step?.kind === "mark_paid"
                  ? "Mark the commission paid"
                  : step?.kind === "dispute"
                    ? "Dispute the commission"
                    : "Settle the dispute"}
              </T>
            </DialogTitle>
            <DialogDescription>
              {step ? `${step.row.title} · ${formatMoney(step.row.amount, step.row.currency)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {step?.kind === "resolve" ? (
            <div className="space-y-3">
              <fieldset className="grid gap-2 sm:grid-cols-2">
                <legend className="sr-only">
                  <T>{"Outcome"}</T>
                </legend>
                {(
                  [
                    ["owed", "Commission is owed"],
                    ["cancelled", "No commission"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={outcome === value}
                    onClick={() => setOutcome(value)}
                    className={`rounded-lg border p-3 text-left text-sm ${outcome === value ? "border-primary bg-primary/5" : "border-border"}`}
                  >
                    <T>{label}</T>
                  </button>
                ))}
              </fieldset>
              {outcome === "owed" ? (
                <div className="space-y-2">
                  <Label htmlFor="sale-resolve-amount">
                    {inCurrency(t("Amount owed (KES)"), step.row.currency)}
                  </Label>
                  <Input
                    id="sale-resolve-amount"
                    type="number"
                    min={0}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="sale-commission-text">
              <T>
                {step?.kind === "mark_paid"
                  ? "How was it paid? (optional)"
                  : step?.kind === "dispute"
                    ? "What is wrong?"
                    : "Decision (both sides see it)"}
              </T>
            </Label>
            <Textarea
              id="sale-commission-text"
              rows={3}
              maxLength={1000}
              placeholder={step?.kind === "mark_paid" ? t("e.g. M-Pesa, 3 Dec") : undefined}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setStep(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button
              disabled={
                busy ||
                !step ||
                (step.kind !== "mark_paid" && text.trim().length < 3) ||
                (step.kind === "resolve" &&
                  outcome === "owed" &&
                  !(amountValue >= 0 && amount !== ""))
              }
              onClick={() => {
                if (!step) return;
                if (step.kind === "mark_paid") {
                  void send(step.row, { action: "mark_paid", note: text.trim() }, "Marked paid");
                } else if (step.kind === "dispute") {
                  void send(step.row, { action: "dispute", reason: text.trim() }, "Dispute sent");
                } else {
                  void send(
                    step.row,
                    {
                      action: "resolve",
                      outcome,
                      amount: outcome === "owed" ? Math.round(amountValue) : undefined,
                      note: text.trim(),
                    },
                    "Dispute settled",
                  );
                }
              }}
            >
              <T>{"Save"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
