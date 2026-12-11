"use client";

import { Check, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import type { Appointment } from "@/components/management/ManagementPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMoney, inCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface Statement {
  period: string;
  currency?: string;
  unconverted?: boolean;
  rentTo: "owner" | "manager";
  feePercent: number;
  invoices: number;
  billed: number;
  collected: number;
  rentCollected: number;
  fee: number;
  repairs: number;
  remitted: number;
  feeDueToManager: number;
  dueToOwner: number;
  remittances: {
    id: string;
    amount: number;
    currency?: string;
    method: string;
    reference: string;
    note: string;
    paidOn: string;
    status: "recorded" | "confirmed" | "disputed";
    disputeReason: string;
  }[];
}

const METHOD_WORD: Record<string, string> = {
  mpesa: "M-Pesa",
  bank: "Bank transfer",
  cash: "Cash",
  other: "Other",
};

const REMITTANCE_WORD = {
  recorded: "Waiting for the owner",
  confirmed: "Confirmed",
  disputed: "Disputed",
} as const;

const thisMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "Something went wrong");
  return json;
}

/** One month of a managed property: what came in, the fee, repairs, and money sent on. */
export function StatementDialog({
  appointment,
  side,
  onClose,
}: {
  appointment: Appointment;
  side: "owner" | "manager";
  onClose: () => void;
}) {
  const t = useT();
  const [period, setPeriod] = useState(thisMonth);
  const [statement, setStatement] = useState<Statement | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [form, setForm] = useState({
    amount: "",
    method: "mpesa",
    reference: "",
    paidOn: new Date().toISOString().slice(0, 10),
  });
  const [disputeId, setDisputeId] = useState("");
  const [disputeReason, setDisputeReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/v1/manager-appointments/${appointment.id}/statement?period=${period}`,
        { cache: "no-store" },
      );
      const json = await res.json().catch(() => ({}));
      setStatement(res.ok ? json.data : null);
    } finally {
      setLoading(false);
    }
  }, [appointment.id, period]);

  useEffect(() => {
    void load();
  }, [load]);

  const record = async () => {
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error(t("Enter the amount"));
      return;
    }
    setBusy(true);
    try {
      await postJson(`/api/v1/manager-appointments/${appointment.id}/remittances`, {
        period,
        amount,
        method: form.method,
        reference: form.reference.trim(),
        paidOn: form.paidOn,
      });
      toast.success(t("Recorded. The owner will confirm it."));
      setRecording(false);
      setForm((f) => ({ ...f, amount: "", reference: "" }));
      await load();
    } catch (err) {
      toast.error(t("Could not record it"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const answer = async (id: string, action: "confirm" | "dispute") => {
    setBusy(true);
    try {
      await postJson(`/api/v1/remittances/${id}`, {
        action,
        ...(action === "dispute" ? { reason: disputeReason.trim() } : {}),
      });
      toast.success(t(action === "confirm" ? "Confirmed" : "Disputed"));
      setDisputeId("");
      setDisputeReason("");
      await load();
    } catch (err) {
      toast.error(t("Could not save your answer"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const line = (label: string, value: number, strong = false) => (
    <div
      className={`flex items-center justify-between gap-4 py-1.5 ${strong ? "font-semibold" : ""}`}
    >
      <span className="text-muted-foreground">
        <T>{label}</T>
      </span>
      <span className="tabular-nums">{formatMoney(value, statement?.currency)}</span>
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <T>{"Owner statement"}</T>
          </DialogTitle>
          <DialogDescription>
            {appointment.propertyTitle} ·{" "}
            {t("Fee {fee}% of rent collected", { fee: String(appointment.feePercent) })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="statement-month">{t("Month")}</Label>
          <Input
            id="statement-month"
            type="month"
            value={period}
            max={thisMonth()}
            onChange={(e) => e.target.value && setPeriod(e.target.value)}
          />
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground">
            <T>{"Loading…"}</T>
          </p>
        ) : !statement ? (
          <p className="text-sm text-destructive">
            <T>{"Could not load the statement."}</T>
          </p>
        ) : (
          <div className="space-y-5 text-sm">
            <div className="divide-y divide-border rounded-xl border border-border px-4">
              {line("Rent and charges billed", statement.billed)}
              {line("Collected from tenants", statement.collected)}
              {line("Of which rent", statement.rentCollected)}
              {line("Management fee", statement.fee)}
              {line("Repairs paid by the owner", statement.repairs)}
              {statement.rentTo === "manager"
                ? line("Already sent to the owner", statement.remitted)
                : null}
              {statement.rentTo === "manager"
                ? line("Still to send to the owner", statement.dueToOwner, true)
                : line("Fee due to the manager", statement.feeDueToManager, true)}
            </div>
            <p className="text-xs text-muted-foreground">
              <T>
                {statement.rentTo === "manager"
                  ? "Tenants pay the manager. Collected less the fee and repairs is the owner's; the manager records what they send."
                  : "Tenants pay the owner. The owner pays the manager the fee outside the platform."}
              </T>
            </p>

            {statement.unconverted && (
              <p className="text-xs text-muted-foreground">
                {t(
                  "Some amounts are in another currency and no rate was available, so they are shown as recorded.",
                )}
              </p>
            )}
            {statement.rentTo === "manager" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-medium">
                    <T>{"Money sent to the owner"}</T>
                  </h3>
                  {side === "manager" && appointment.status === "active" && !recording && (
                    <Button size="sm" className="rounded-full" onClick={() => setRecording(true)}>
                      <Plus className="mr-1 h-4 w-4" />
                      <T>{"Record"}</T>
                    </Button>
                  )}
                </div>
                {recording && (
                  <div className="space-y-3 rounded-xl border border-border p-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="rem-amount">
                          {inCurrency(t("Amount (KES)"), statement?.currency)}
                        </Label>
                        <Input
                          id="rem-amount"
                          type="number"
                          inputMode="decimal"
                          min={0}
                          value={form.amount}
                          onChange={(e) => setForm({ ...form, amount: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>{t("How")}</Label>
                        <Select
                          value={form.method}
                          onValueChange={(v) => setForm({ ...form, method: v })}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(METHOD_WORD).map(([value, label]) => (
                              <SelectItem key={value} value={value}>
                                {t(label)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="rem-ref">{t("Reference (M-Pesa or bank)")}</Label>
                        <Input
                          id="rem-ref"
                          value={form.reference}
                          maxLength={100}
                          onChange={(e) => setForm({ ...form, reference: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="rem-date">{t("Sent on")}</Label>
                        <Input
                          id="rem-date"
                          type="date"
                          value={form.paidOn}
                          max={new Date().toISOString().slice(0, 10)}
                          onChange={(e) => setForm({ ...form, paidOn: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                      <Button
                        variant="outline"
                        className="rounded-full"
                        disabled={busy}
                        onClick={() => setRecording(false)}
                      >
                        <T>{"Cancel"}</T>
                      </Button>
                      <Button
                        className="rounded-full"
                        disabled={busy}
                        onClick={() => void record()}
                      >
                        <T>{"Save"}</T>
                      </Button>
                    </div>
                  </div>
                )}
                {statement.remittances.length === 0 ? (
                  <p className="text-muted-foreground">
                    <T>{"Nothing recorded for this month."}</T>
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {statement.remittances.map((r) => (
                      <li key={r.id} className="rounded-xl border border-border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium tabular-nums">
                            {formatMoney(r.amount, r.currency)}
                          </span>
                          <Badge
                            className={
                              r.status === "confirmed"
                                ? "bg-success/15 text-success hover:opacity-100"
                                : r.status === "disputed"
                                  ? "bg-destructive/15 text-destructive hover:opacity-100"
                                  : "bg-warning/15 text-warning hover:opacity-100"
                            }
                          >
                            <T>{REMITTANCE_WORD[r.status]}</T>
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t(METHOD_WORD[r.method] ?? "Other")} · {formatDate(r.paidOn)}
                          {r.reference ? ` · ${r.reference}` : ""}
                        </p>
                        {r.status === "disputed" && r.disputeReason ? (
                          <p className="mt-1 text-xs text-destructive">{r.disputeReason}</p>
                        ) : null}
                        {side === "owner" && r.status === "recorded" && (
                          <div className="mt-2 space-y-2">
                            {disputeId === r.id ? (
                              <>
                                <Input
                                  value={disputeReason}
                                  maxLength={500}
                                  placeholder={t("What is wrong?")}
                                  onChange={(e) => setDisputeReason(e.target.value)}
                                />
                                <div className="grid grid-cols-2 gap-2">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="rounded-full"
                                    onClick={() => setDisputeId("")}
                                  >
                                    <T>{"Cancel"}</T>
                                  </Button>
                                  <Button
                                    size="sm"
                                    className="rounded-full"
                                    disabled={busy || disputeReason.trim().length < 3}
                                    onClick={() => void answer(r.id, "dispute")}
                                  >
                                    <T>{"Send"}</T>
                                  </Button>
                                </div>
                              </>
                            ) : (
                              <div className="grid grid-cols-2 gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="rounded-full"
                                  disabled={busy}
                                  onClick={() => setDisputeId(r.id)}
                                >
                                  <X className="mr-1 h-4 w-4" />
                                  <T>{"Dispute"}</T>
                                </Button>
                                <Button
                                  size="sm"
                                  className="rounded-full"
                                  disabled={busy}
                                  onClick={() => void answer(r.id, "confirm")}
                                >
                                  <Check className="mr-1 h-4 w-4" />
                                  <T>{"Confirm"}</T>
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
