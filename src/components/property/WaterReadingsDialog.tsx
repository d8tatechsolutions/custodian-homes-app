"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { useScopeCurrency } from "@/components/money/currency-scope";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { currentPeriod } from "@/lib/invoicing";
import { isUserFacingError } from "@/lib/public-error";
import { waterCharge } from "@/lib/water-charge";

interface SheetRow {
  unitId: string;
  name: string;
  previousReading: number | null;
  reading: {
    previousReading: number;
    currentReading: number;
    units: number;
    amount: number;
    status: "recorded" | "billed";
  } | null;
}

function lastMonths(count: number): string[] {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < count; i += 1) {
    const at = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 15));
    out.push(currentPeriod(at));
  }
  return out;
}

const monthName = (period: string) =>
  formatDate(`${period}-15T12:00:00.000Z`, { month: "long", year: "numeric" });

/**
 * Water meter readings for a property (client decision INV-7): one card per
 * unit for the chosen month. A saved reading is charged at the property's
 * water rate on the tenant's invoice for that month, or the next one.
 */
export function WaterReadingsDialog({
  propertyId,
  onClose,
}: {
  propertyId: string;
  onClose: () => void;
}) {
  const currency = useScopeCurrency();
  const t = useT();
  const months = lastMonths(3);
  const [period, setPeriod] = useState(months[0]);
  const [sheet, setSheet] = useState<{ rate: number; units: SheetRow[] } | null>(null);
  const [entries, setEntries] = useState<Record<string, { previous: string; current: string }>>({});
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setSheet(null);
    setError("");
    const res = await fetch(`/api/v1/properties/${propertyId}/water-readings?period=${period}`, {
      cache: "no-store",
    }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      setError(json.error || "Could not load the readings");
      setSheet({ rate: 0, units: [] });
      return;
    }
    setSheet(json.data);
    setEntries({});
  }, [propertyId, period]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (row: SheetRow) => {
    const entry = entries[row.unitId] ?? { previous: "", current: "" };
    setSaving(row.unitId);
    try {
      const res = await fetch(`/api/v1/properties/${propertyId}/water-readings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId: row.unitId,
          period,
          currentReading: Number(entry.current),
          ...(row.previousReading === null ? { previousReading: Number(entry.previous) } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save the reading");
      toast.success(
        t("Reading saved: {amount}", { amount: formatMoney(json.data?.amount ?? 0, currency) }),
      );
      await load();
    } catch (err) {
      toast.error(t("Could not save the reading"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setSaving("");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <T>{"Water readings"}</T>
          </DialogTitle>
          <DialogDescription>
            {sheet && sheet.rate > 0
              ? t("Charged at {rate} per cubic metre on the tenant's invoice.", {
                  rate: formatMoney(sheet.rate, currency),
                })
              : t("Enter each unit's meter reading for the month.")}
          </DialogDescription>
        </DialogHeader>

        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger aria-label={t("Month")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {months.map((m) => (
              <SelectItem key={m} value={m}>
                {monthName(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {!sheet ? (
          <p className="text-sm text-muted-foreground">
            <T>{"Loading…"}</T>
          </p>
        ) : error ? (
          <p className="text-sm text-muted-foreground">{t(error)}</p>
        ) : sheet.rate <= 0 ? (
          <p className="rounded-xl border border-border p-3 text-sm text-muted-foreground">
            <T>
              {"Water is not metered here. The owner sets a water rate in Billing settings first."}
            </T>
          </p>
        ) : sheet.units.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"This property has no units yet."}</T>
          </p>
        ) : (
          <ul className="space-y-2">
            {sheet.units.map((row) => {
              const entry = entries[row.unitId] ?? { previous: "", current: "" };
              const previous =
                row.previousReading ?? (entry.previous === "" ? null : Number(entry.previous));
              const current = entry.current === "" ? null : Number(entry.current);
              const preview =
                previous !== null && current !== null && current >= previous
                  ? waterCharge(previous, current, sheet.rate, currency)
                  : null;
              return (
                <li key={row.unitId} className="rounded-xl border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{row.name}</span>
                    {row.reading ? (
                      <Badge variant="outline" className="rounded-full">
                        <T>
                          {row.reading.status === "billed"
                            ? "On the invoice"
                            : "Waiting for the invoice"}
                        </T>
                      </Badge>
                    ) : null}
                  </div>
                  {row.reading ? (
                    <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                      {t("{from} → {to}: {units} m³, {amount}", {
                        from: String(row.reading.previousReading),
                        to: String(row.reading.currentReading),
                        units: String(row.reading.units),
                        amount: formatMoney(row.reading.amount, currency),
                      })}
                    </p>
                  ) : (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {row.previousReading === null ? (
                        <Input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          aria-label={t("Previous reading")}
                          placeholder={t("Previous")}
                          value={entry.previous}
                          onChange={(e) =>
                            setEntries({
                              ...entries,
                              [row.unitId]: { ...entry, previous: e.target.value },
                            })
                          }
                        />
                      ) : (
                        <p className="self-center text-xs text-muted-foreground tabular-nums">
                          {t("Previous: {n}", { n: String(row.previousReading) })}
                        </p>
                      )}
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        aria-label={t("This month's reading")}
                        placeholder={t("Now")}
                        value={entry.current}
                        onChange={(e) =>
                          setEntries({
                            ...entries,
                            [row.unitId]: { ...entry, current: e.target.value },
                          })
                        }
                      />
                      <p className="self-center text-xs text-muted-foreground tabular-nums">
                        {preview
                          ? t("{units} m³, {amount}", {
                              units: String(preview.units),
                              amount: formatMoney(preview.amount, currency),
                            })
                          : ""}
                      </p>
                      <Button
                        size="sm"
                        className="rounded-full"
                        disabled={saving !== "" || !preview}
                        onClick={() => void save(row)}
                      >
                        <T>{"Save"}</T>
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
