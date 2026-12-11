"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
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
import { useAuth } from "@/hooks/use-auth";
import { formatMoney, inCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface CreditEntry {
  id: string;
  kind: "overpayment" | "applied" | "refund" | "deposit_refund";
  amount: number;
  /** Missing = KES. */
  currency?: string;
  method: string;
  reference: string;
  reason: string;
  createdAt: string | null;
}

const KIND_WORD: Record<CreditEntry["kind"], string> = {
  overpayment: "Paid more than owed",
  applied: "Used on an invoice",
  refund: "Refunded",
  deposit_refund: "Deposit refunded",
};

/**
 * A tenant's credit (decisions PAY-1, PAY-8): money paid beyond what was owed
 * is used on their next invoice, or refunded. Only the owner or property
 * manager records a refund; it is paid outside the platform.
 */
export function TenantCreditDialog({
  tenant,
  onClose,
}: {
  tenant: { _id: string; name: string };
  onClose: () => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const canRefund = user?.role === "admin" || user?.role === "system-admin";
  const [data, setData] = useState<{
    balance: number;
    currency?: string;
    entries: CreditEntry[];
  } | null>(null);
  const [form, setForm] = useState({ amount: "", method: "M-Pesa", reference: "", reason: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/v1/tenants/${tenant._id}/credit`, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    setData(res.ok && json.data ? json.data : { balance: 0, entries: [] });
  }, [tenant._id]);

  useEffect(() => {
    void load();
  }, [load]);

  const refund = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/tenants/${tenant._id}/credit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(form.amount),
          method: form.method,
          reference: form.reference.trim(),
          reason: form.reason.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not record the refund");
      toast.success(t("Refund recorded"));
      setForm({ amount: "", method: "M-Pesa", reference: "", reason: "" });
      await load();
    } catch (err) {
      toast.error(t("Could not record the refund"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <T>{"Credit"}</T>
          </DialogTitle>
          <DialogDescription>
            {tenant.name}
            {data
              ? ` · ${t("Balance {amount}", { amount: formatMoney(data.balance, data.currency) })}`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          <T>
            {
              "Money paid beyond what was owed. It is used on the tenant's next invoice automatically, or you can refund it."
            }
          </T>
        </p>
        {!data ? (
          <p className="text-sm text-muted-foreground">
            <T>{"Loading…"}</T>
          </p>
        ) : data.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"No credit yet."}</T>
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {data.entries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>
                  <T>{KIND_WORD[e.kind] ?? e.kind}</T>
                  {e.reason ? (
                    <span className="block text-xs text-muted-foreground">{e.reason}</span>
                  ) : null}
                  <span className="block text-xs text-muted-foreground">
                    {e.createdAt ? formatDate(e.createdAt) : ""}
                    {e.reference ? ` · ${e.reference}` : ""}
                  </span>
                </span>
                <span
                  className={`tabular-nums ${e.amount < 0 ? "text-muted-foreground" : "text-success"}`}
                >
                  {e.amount < 0 ? "−" : "+"}
                  {formatMoney(Math.abs(e.amount), e.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}

        {canRefund && data && data.balance > 0 && (
          <div className="space-y-3 rounded-xl border border-border p-3">
            <h3 className="text-sm font-medium">
              <T>{"Record a refund"}</T>
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="refund-amount">
                  {inCurrency(t("Amount (KES)"), data?.currency)}
                </Label>
                <Input
                  id="refund-amount"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={data.balance}
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("How")}</Label>
                <Select value={form.method} onValueChange={(v) => setForm({ ...form, method: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["M-Pesa", "Bank", "Cash", "Cheque", "Other"].map((m) => (
                      <SelectItem key={m} value={m}>
                        {t(m)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="refund-ref">{t("Reference (M-Pesa or bank)")}</Label>
                <Input
                  id="refund-ref"
                  value={form.reference}
                  maxLength={100}
                  onChange={(e) => setForm({ ...form, reference: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="refund-reason">{t("Reason")}</Label>
                <Input
                  id="refund-reason"
                  value={form.reason}
                  maxLength={500}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button
                className="rounded-full"
                disabled={
                  saving ||
                  !(Number(form.amount) > 0) ||
                  Number(form.amount) > data.balance ||
                  form.reason.trim().length < 3
                }
                onClick={() => void refund()}
              >
                <T>{"Record refund"}</T>
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
