"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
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
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { formatDate, formatKES } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { nextPeriod, type RentChangeView } from "@/lib/rent-period";

interface LeaseView {
  id: string;
  rent: number;
  startDate: string | null;
  endDate: string | null;
  rentNoticeDays: number;
  earliestPeriod: string;
  rentChanges: RentChangeView[];
}

const STATUS_WORD: Record<RentChangeView["status"], string> = {
  scheduled: "Waiting",
  applied: "In force",
  cancelled: "Cancelled",
};

/** "2027-02" → "February 2027" in the screen's language. */
function monthName(period: string): string {
  // Mid-month, so no time zone moves it into the month before.
  return formatDate(`${period}-15T12:00:00.000Z`, { month: "long", year: "numeric" });
}

/** The 12 months a new rent may start in, from the earliest the notice allows. */
function monthsFrom(earliest: string, endDate: string | null): string[] {
  const out: string[] = [];
  const end = endDate ? endDate.slice(0, 7) : "";
  let period = earliest;
  for (let i = 0; i < 12; i += 1) {
    if (end && period > end) break;
    out.push(period);
    period = nextPeriod(period);
  }
  return out;
}

/**
 * A tenant's lease (client decision TEN-2): the rent now, a change that is
 * waiting, and every earlier change. The owner or property manager sets a new
 * rent from a month at least the property's notice away; the tenant is told.
 */
export function TenantLeaseDialog({
  tenant,
  onClose,
}: {
  tenant: { _id: string; name: string };
  onClose: () => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const canChange = user?.role === "admin" || user?.role === "system-admin";
  const [leases, setLeases] = useState<LeaseView[] | null>(null);
  const [editing, setEditing] = useState("");
  const [form, setForm] = useState({ amount: "", period: "", reason: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/v1/tenants/${tenant._id}/leases`, { cache: "no-store" }).catch(
      () => null,
    );
    const json = res?.ok ? await res.json().catch(() => ({})) : {};
    setLeases(Array.isArray(json.data) ? json.data : []);
  }, [tenant._id]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/tenants/${tenant._id}/leases`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save");
      toast.success(t(done));
      setEditing("");
      setForm({ amount: "", period: "", reason: "" });
      await load();
    } catch (err) {
      toast.error(t("Could not save"), {
        description: err instanceof Error ? t(err.message) : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const editingLease = useMemo(
    () => leases?.find((lease) => lease.id === editing) ?? null,
    [leases, editing],
  );
  const months = editingLease ? monthsFrom(editingLease.earliestPeriod, editingLease.endDate) : [];
  const amount = Number(form.amount);
  const canSave =
    !busy && amount > 0 && amount !== editingLease?.rent && months.includes(form.period);

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Lease: {name}", { name: tenant.name })}</DialogTitle>
          <DialogDescription>
            <T>{"The rent, changes waiting and earlier changes."}</T>
          </DialogDescription>
        </DialogHeader>

        {leases === null ? (
          <p className="text-sm text-muted-foreground">
            <T>{"Loading…"}</T>
          </p>
        ) : leases.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"No active lease. A lease starts when the tenant is given a unit."}</T>
          </p>
        ) : (
          <div className="space-y-4">
            {leases.map((lease) => {
              const waiting = lease.rentChanges.find((c) => c.status === "scheduled");
              return (
                <div
                  key={lease.id}
                  className="space-y-3 rounded-2xl border border-border bg-card p-4 text-sm"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-display text-lg font-semibold tabular-nums">
                      {t("{amount} a month", { amount: formatKES(lease.rent) })}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {lease.endDate
                        ? t("{start} to {end}", {
                            start: formatDate(lease.startDate),
                            end: formatDate(lease.endDate),
                          })
                        : t("Since {date}", { date: formatDate(lease.startDate) })}
                    </span>
                  </div>

                  {waiting ? (
                    <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3">
                      <p>
                        {t("Changes to {amount} from {month}.", {
                          amount: formatKES(waiting.toAmount),
                          month: monthName(waiting.effectivePeriod),
                        })}
                      </p>
                      {waiting.reason ? (
                        <p className="text-xs text-muted-foreground">{waiting.reason}</p>
                      ) : null}
                      {canChange && (
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            variant="outline"
                            className="rounded-full"
                            disabled={busy}
                            onClick={() =>
                              void send(
                                {
                                  action: "cancel-rent-change",
                                  leaseId: lease.id,
                                  changeId: waiting.id,
                                },
                                "Rent change cancelled. The tenant has been told.",
                              )
                            }
                          >
                            <T>{"Cancel the change"}</T>
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : canChange && editing !== lease.id ? (
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        className="rounded-full"
                        onClick={() => {
                          setEditing(lease.id);
                          setForm({ amount: "", period: lease.earliestPeriod, reason: "" });
                        }}
                      >
                        <T>{"Change rent"}</T>
                      </Button>
                    </div>
                  ) : null}

                  {editing === lease.id && !waiting && (
                    <div className="space-y-3 rounded-xl border border-border p-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="rent-new">{t("New rent (KES a month)")}</Label>
                          <Input
                            id="rent-new"
                            type="number"
                            inputMode="decimal"
                            min={1}
                            value={form.amount}
                            onChange={(e) => setForm({ ...form, amount: e.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="rent-month">{t("Starts in")}</Label>
                          <Select
                            value={form.period}
                            onValueChange={(value) => setForm({ ...form, period: value })}
                          >
                            <SelectTrigger id="rent-month">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {months.map((month) => (
                                <SelectItem key={month} value={month}>
                                  {monthName(month)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {t(
                          "This property gives {days} days' notice of a rent change, so the earliest month is {month}.",
                          {
                            days: String(lease.rentNoticeDays),
                            month: monthName(lease.earliestPeriod),
                          },
                        )}
                      </p>
                      <div className="space-y-1">
                        <Label htmlFor="rent-reason">{t("Reason (the tenant sees it)")}</Label>
                        <Textarea
                          id="rent-reason"
                          maxLength={500}
                          value={form.reason}
                          onChange={(e) => setForm({ ...form, reason: e.target.value })}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                        <Button
                          variant="outline"
                          className="rounded-full"
                          disabled={busy}
                          onClick={() => setEditing("")}
                        >
                          <T>{"Back"}</T>
                        </Button>
                        <Button
                          className="rounded-full"
                          disabled={!canSave}
                          onClick={() =>
                            void send(
                              {
                                action: "change-rent",
                                leaseId: lease.id,
                                amount,
                                effectivePeriod: form.period,
                                reason: form.reason.trim() || undefined,
                              },
                              "Rent change set. The tenant has been told.",
                            )
                          }
                        >
                          <T>{"Set new rent"}</T>
                        </Button>
                      </div>
                    </div>
                  )}

                  {lease.rentChanges.some((c) => c.status !== "scheduled") && (
                    <div className="space-y-2">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        <T>{"Rent history"}</T>
                      </p>
                      <ul className="space-y-1">
                        {lease.rentChanges
                          .filter((c) => c.status !== "scheduled")
                          .map((c) => (
                            <li
                              key={c.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <span className="tabular-nums">
                                {t("{from} to {to}, from {month}", {
                                  from: formatKES(c.fromAmount),
                                  to: formatKES(c.toAmount),
                                  month: monthName(c.effectivePeriod),
                                })}
                              </span>
                              <Badge variant="outline" className="rounded-full">
                                <T>{STATUS_WORD[c.status]}</T>
                              </Badge>
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
