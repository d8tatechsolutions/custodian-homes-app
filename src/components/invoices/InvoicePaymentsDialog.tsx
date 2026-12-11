"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { ChargeDetails } from "@/components/invoices/ChargeDetails";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import type { Invoice } from "@/types/invoicing";

interface LedgerRow {
  id: string;
  amount: number;
  method: string;
  reference: string;
  paidOn: string;
  status: "recorded" | "pending_confirmation" | "reversed" | "declined";
  source: string;
  receiptNumber: string;
  recordedByRole: string;
  reversalReason: string;
  needsReview: boolean;
  reviewNote: string;
}

const STATUS_WORD: Record<LedgerRow["status"], string> = {
  recorded: "Counted",
  pending_confirmation: "Waiting for confirmation",
  reversed: "Reversed",
  declined: "Not confirmed",
};

/**
 * Every payment on an invoice (decision PAY-4, 2026-12-03), with the actions
 * each role may take: confirm or decline a caretaker's cash (owner, manager,
 * custodian), reverse a counted payment with a reason (owner and manager).
 */
export function InvoicePaymentsDialog({
  invoice,
  onClose,
  onChanged,
}: {
  invoice: Invoice;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [busy, setBusy] = useState("");
  const [asking, setAsking] = useState<{ id: string; action: "decline" | "reverse" } | null>(null);
  const [reason, setReason] = useState("");
  const canConfirm =
    user?.role === "admin" || user?.role === "custodian" || user?.role === "system-admin";
  const canReverse = user?.role === "admin" || user?.role === "system-admin";

  const load = useCallback(async () => {
    const res = await fetch(`/api/v1/invoices/${invoice._id}/payments`, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    setRows(res.ok && Array.isArray(json.data) ? json.data : []);
  }, [invoice._id]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: string, action: string, why?: string) => {
    setBusy(id);
    try {
      const res = await fetch(`/api/v1/invoice-payments/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(why ? { reason: why } : {}) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Something went wrong");
      const done: Record<string, string> = {
        confirm: "Payment confirmed",
        decline: "Entry declined",
        reverse: "Payment reversed",
        reviewed: "Marked as looked at",
      };
      toast.success(t(done[action] ?? "Saved"));
      setAsking(null);
      setReason("");
      await load();
      onChanged();
    } catch (err) {
      toast.error(t("Could not update the payment"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusy("");
    }
  };

  // INV-4: the owner side may take a late fee off an unpaid invoice.
  const lateFee = (invoice.lines ?? []).find((line) => line.kind === "late_fee");
  const canWaive =
    canReverse &&
    lateFee !== undefined &&
    invoice.status !== "paid" &&
    invoice.status !== "void" &&
    invoice.status !== "draft";
  const waive = async () => {
    setBusy("late-fee");
    try {
      const res = await fetch(`/api/v1/invoices/${invoice._id}/late-fee`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "waive" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not waive the late fee");
      toast.success(t("Late fee waived"));
      onChanged();
      onClose();
    } catch (err) {
      toast.error(t("Could not waive the late fee"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusy("");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <T>{"Payments"}</T>
          </DialogTitle>
          <DialogDescription>
            {invoice.invoiceNumber} ·{" "}
            {t("{paid} of {due} paid", {
              paid: formatMoney(invoice.amountPaid ?? 0, invoice.currency),
              due: formatMoney(invoice.amountDue, invoice.currency),
            })}
          </DialogDescription>
        </DialogHeader>
        <ChargeDetails
          invoice={invoice}
          side={canReverse ? "owner" : "staff"}
          onChanged={() => {
            onChanged();
            onClose();
          }}
        />
        {invoice.invoiceNumber ? (
          <a
            href={`/api/v1/invoices/${invoice._id}/pdf`}
            target="_blank"
            rel="noopener"
            className="self-start text-sm font-medium text-primary underline"
          >
            <T>{"Invoice (PDF)"}</T>
          </a>
        ) : null}
        {canWaive && lateFee && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
            <span>
              {t("Late fee {amount}", { amount: formatMoney(lateFee.amount, invoice.currency) })}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              disabled={busy !== ""}
              onClick={() => void waive()}
            >
              <T>{"Waive"}</T>
            </Button>
          </div>
        )}
        {!rows ? (
          <p className="text-sm text-muted-foreground">
            <T>{"Loading…"}</T>
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"No payments recorded yet."}</T>
          </p>
        ) : (
          <ul className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className="rounded-xl border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium tabular-nums">
                    {formatMoney(row.amount, invoice.currency)}
                  </span>
                  <Badge variant="outline" className="rounded-full">
                    <T>{STATUS_WORD[row.status]}</T>
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {row.receiptNumber} · {t(row.method)} · {formatDate(row.paidOn)}
                  {row.reference ? ` · ${row.reference}` : ""}
                </p>
                {row.status === "recorded" ? (
                  <a
                    href={`/api/v1/invoice-payments/${row.id}/receipt`}
                    target="_blank"
                    rel="noopener"
                    className="mt-1 inline-block text-xs font-medium text-primary underline"
                  >
                    <T>{"Receipt (PDF)"}</T>
                  </a>
                ) : null}
                {row.reversalReason ? (
                  <p className="mt-1 text-xs text-destructive">{row.reversalReason}</p>
                ) : null}
                {row.needsReview && row.reviewNote ? (
                  <p className="mt-1 rounded-lg bg-warning/10 p-2 text-xs">{row.reviewNote}</p>
                ) : null}

                {asking?.id === row.id ? (
                  <div className="mt-2 space-y-2">
                    <Textarea
                      value={reason}
                      maxLength={500}
                      placeholder={t("Reason (kept in the history)")}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-full"
                        onClick={() => setAsking(null)}
                      >
                        <T>{"Back"}</T>
                      </Button>
                      <Button
                        size="sm"
                        className="rounded-full"
                        disabled={busy === row.id || reason.trim().length < 3}
                        onClick={() => void act(row.id, asking.action, reason.trim())}
                      >
                        <T>{asking.action === "reverse" ? "Reverse payment" : "Decline entry"}</T>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap justify-end gap-2">
                    {row.status === "pending_confirmation" && canConfirm && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          disabled={busy === row.id}
                          onClick={() => setAsking({ id: row.id, action: "decline" })}
                        >
                          <T>{"Decline"}</T>
                        </Button>
                        <Button
                          size="sm"
                          className="rounded-full"
                          disabled={busy === row.id}
                          onClick={() => void act(row.id, "confirm")}
                        >
                          <T>{"Confirm"}</T>
                        </Button>
                      </>
                    )}
                    {row.status === "recorded" && row.needsReview && canConfirm && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-full"
                        disabled={busy === row.id}
                        onClick={() => void act(row.id, "reviewed")}
                      >
                        <T>{"Mark as looked at"}</T>
                      </Button>
                    )}
                    {row.status === "recorded" && canReverse && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-full text-destructive"
                        disabled={busy === row.id}
                        onClick={() => setAsking({ id: row.id, action: "reverse" })}
                      >
                        <T>{"Reverse"}</T>
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
