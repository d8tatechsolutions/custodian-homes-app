"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { useScopeCurrency } from "@/components/money/currency-scope";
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
import { Switch } from "@/components/ui/switch";
import { inCurrency } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import { DEFAULT_BILLING, type PropertyBilling } from "@/lib/property-billing";
import { isUserFacingError } from "@/lib/public-error";

/**
 * How a property bills its tenants (client decisions 2026-12-03): due day,
 * part months by the day, deposit months, notice to move out, notice before a
 * rent change, late fee and the water rate. Owner or property manager only.
 */
export function BillingSettingsDialog({
  propertyId,
  onClose,
}: {
  propertyId: string;
  onClose: () => void;
}) {
  const currency = useScopeCurrency();
  const t = useT();
  const [form, setForm] = useState<PropertyBilling | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let ignore = false;
    fetch(`/api/v1/properties/${propertyId}/billing`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { data: DEFAULT_BILLING }))
      .then((json) => !ignore && setForm(json.data ?? DEFAULT_BILLING))
      .catch(() => !ignore && setForm(DEFAULT_BILLING));
    return () => {
      ignore = true;
    };
  }, [propertyId]);

  const num = (value: string) => (value === "" ? 0 : Number(value));

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/properties/${propertyId}/billing`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save the settings");
      toast.success(t("Billing settings saved"));
      onClose();
    } catch (err) {
      toast.error(t("Could not save the settings"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const field = (
    id: string,
    label: string,
    hint: string,
    value: number,
    onChange: (v: number) => void,
    attrs: { min?: number; max?: number; step?: string } = {},
  ) => (
    <div className="space-y-1">
      <Label htmlFor={id}>{inCurrency(t(label), currency)}</Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={attrs.min ?? 0}
        max={attrs.max}
        step={attrs.step ?? "1"}
        value={value}
        onChange={(e) => onChange(num(e.target.value))}
      />
      <p className="text-xs text-muted-foreground">{t(hint)}</p>
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <T>{"Billing settings"}</T>
          </DialogTitle>
          <DialogDescription>
            <T>{"How tenants of this property are billed. Changes apply to new invoices."}</T>
          </DialogDescription>
        </DialogHeader>
        {!form ? (
          <p className="text-sm text-muted-foreground">
            <T>{"Loading…"}</T>
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {field(
              "b-due",
              "Rent due day",
              "Day of the month rent for that month is due (1 to 28).",
              form.dueDay,
              (v) => setForm({ ...form, dueDay: v }),
              { min: 1, max: 28 },
            )}
            {field(
              "b-deposit",
              "Deposit (months of rent)",
              "Billed before move-in, unless the unit's listing says otherwise.",
              form.depositMonths,
              (v) => setForm({ ...form, depositMonths: v }),
              { max: 12, step: "0.5" },
            )}
            {field(
              "b-notice",
              "Notice to move out (days)",
              "Tenants must give at least this much notice.",
              form.noticeDays,
              (v) => setForm({ ...form, noticeDays: v }),
              { max: 365 },
            )}
            {field(
              "b-rent-notice",
              "Notice before a rent change (days)",
              "A new rent starts no sooner than this.",
              form.rentNoticeDays,
              (v) => setForm({ ...form, rentNoticeDays: v }),
              { max: 365 },
            )}
            <div className="flex items-start justify-between gap-3 rounded-xl border border-border p-3 sm:col-span-2">
              <div>
                <Label htmlFor="b-prorate">{t("Charge part months by the day")}</Label>
                <p className="text-xs text-muted-foreground">
                  <T>{"Off: a tenant moving in or out mid-month pays the whole month."}</T>
                </p>
              </div>
              <Switch
                id="b-prorate"
                checked={form.prorate}
                onCheckedChange={(checked) => setForm({ ...form, prorate: checked })}
              />
            </div>
            <div className="space-y-3 rounded-xl border border-border p-3 sm:col-span-2">
              <p className="text-sm font-medium">
                <T>{"Late fee"}</T>
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {field(
                  "b-late-pct",
                  "Percent of the unpaid balance",
                  "0 means no late fee.",
                  form.lateFee.percent,
                  (v) => setForm({ ...form, lateFee: { ...form.lateFee, percent: v } }),
                  { max: 100, step: "0.5" },
                )}
                {field("b-late-cap", "At most (KES)", "0 means no limit.", form.lateFee.cap, (v) =>
                  setForm({ ...form, lateFee: { ...form.lateFee, cap: v } }),
                )}
                {field(
                  "b-late-days",
                  "Days after the due date",
                  "Added once, after this many days.",
                  form.lateFee.afterDays,
                  (v) => setForm({ ...form, lateFee: { ...form.lateFee, afterDays: v } }),
                  { max: 90 },
                )}
              </div>
            </div>
            {field(
              "b-water",
              "Water rate (KES per cubic metre)",
              "0 means water is not metered here.",
              form.waterRate,
              (v) => setForm({ ...form, waterRate: v }),
              { step: "0.5" },
            )}
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={saving} onClick={onClose}>
            <T>{"Cancel"}</T>
          </Button>
          <Button disabled={saving || !form} onClick={() => void save()}>
            <T>{"Save"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
