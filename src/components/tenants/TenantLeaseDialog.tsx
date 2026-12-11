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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { FREQUENCY_WORD, LEASE_FREQUENCIES, type LeaseFrequency } from "@/lib/billing-cycle";
import { formatMoney, inCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { nextPeriod, type RentChangeView } from "@/lib/rent-period";

interface LeaseView {
  id: string;
  rent: number;
  /** Missing = KES. */
  currency?: string;
  startDate: string | null;
  endDate: string | null;
  rentNoticeDays: number;
  earliestPeriod: string;
  rentChanges: RentChangeView[];
  frequency: LeaseFrequency;
  renewals: Array<{
    id: string;
    previousEndDate: string | null;
    newEndDate: string | null;
    createdAt: string | null;
  }>;
}

const DAY_MS = 86_400_000;

/** A stored day (UTC midnight) shown as that same day wherever the reader is. */
function dayName(iso: string | null): string {
  return iso ? formatDate(`${iso.slice(0, 10)}T12:00:00.000Z`) : "—";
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

  /** True when saved. */
  const send = async (body: Record<string, unknown>, done: string): Promise<boolean> => {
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
      return true;
    } catch (err) {
      toast.error(t("Could not save"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
      return false;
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
                      {t("{amount} a month", { amount: formatMoney(lease.rent, lease.currency) })}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {lease.endDate
                        ? t("{start} to {end}", {
                            start: dayName(lease.startDate),
                            end: dayName(lease.endDate),
                          })
                        : t("Since {date}", { date: dayName(lease.startDate) })}
                    </span>
                  </div>

                  <BillingCycle
                    lease={lease}
                    canChange={canChange}
                    busy={busy}
                    onSave={(frequency) =>
                      send(
                        { action: "set-frequency", leaseId: lease.id, frequency },
                        "Billing changed. The tenant has been told.",
                      )
                    }
                  />

                  <LeaseTerm
                    lease={lease}
                    canChange={canChange}
                    busy={busy}
                    onSave={(endDate) =>
                      send(
                        { action: "set-term", leaseId: lease.id, endDate },
                        endDate
                          ? "Lease term saved. The tenant has been told."
                          : "The lease now runs month to month. The tenant has been told.",
                      )
                    }
                  />

                  {waiting ? (
                    <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3">
                      <p>
                        {t("Changes to {amount} from {month}.", {
                          amount: formatMoney(waiting.toAmount, lease.currency),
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
                          <Label htmlFor="rent-new">
                            {inCurrency(t("New rent (KES a month)"), lease.currency)}
                          </Label>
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
                                  from: formatMoney(c.fromAmount, lease.currency),
                                  to: formatMoney(c.toAmount, lease.currency),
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

/**
 * TEN-3: when the lease ends. The owner side renews it to a later date or lets
 * it run month to month; they are reminded 60 days before the end.
 */
function LeaseTerm({
  lease,
  canChange,
  busy,
  onSave,
}: {
  lease: LeaseView;
  canChange: boolean;
  busy: boolean;
  onSave: (endDate: string | null) => Promise<boolean>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [monthToMonth, setMonthToMonth] = useState(false);

  const end = lease.endDate ? new Date(lease.endDate) : null;
  const endingSoon = end !== null && end.getTime() - Date.now() <= 60 * DAY_MS;
  const ended = end !== null && end.getTime() < Date.now() - DAY_MS;
  const tomorrow = new Date(Date.now() + DAY_MS).toISOString().slice(0, 10);
  const dayAfterEnd = end ? new Date(end.getTime() + DAY_MS).toISOString().slice(0, 10) : "";
  const min = dayAfterEnd > tomorrow ? dayAfterEnd : tomorrow;
  const valid = monthToMonth || (date !== "" && date >= min);

  return (
    <div
      className={`space-y-2 rounded-xl border p-3 ${
        endingSoon ? "border-warning/40 bg-warning/10" : "border-border"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          {end
            ? t(ended ? "Ended on {date}" : "Ends on {date}", { date: dayName(lease.endDate) })
            : t("Month to month (no end date)")}
        </span>
        {canChange && !open && (
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => {
              setOpen(true);
              setDate("");
              setMonthToMonth(false);
            }}
          >
            <T>{end ? "Renew" : "Set end date"}</T>
          </Button>
        )}
      </div>
      {ended && (
        <p className="text-xs text-muted-foreground">
          <T>{"No rent invoices are made after the end date. Renew it, or vacate the unit."}</T>
        </p>
      )}
      {open && (
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor={`term-${lease.id}`}>{t("New end date")}</Label>
            <Input
              id={`term-${lease.id}`}
              type="date"
              min={min}
              value={date}
              disabled={monthToMonth}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          {end && (
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor={`m2m-${lease.id}`}>{t("Month to month (no end date)")}</Label>
              <Switch
                id={`m2m-${lease.id}`}
                checked={monthToMonth}
                onCheckedChange={setMonthToMonth}
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button
              variant="outline"
              className="rounded-full"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              <T>{"Back"}</T>
            </Button>
            <Button
              className="rounded-full"
              disabled={busy || !valid}
              onClick={() =>
                void onSave(monthToMonth ? null : date).then((ok) => ok && setOpen(false))
              }
            >
              <T>{"Save"}</T>
            </Button>
          </div>
        </div>
      )}
      {lease.renewals.length > 0 && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {lease.renewals.map((r) => (
            <li key={r.id}>
              {r.newEndDate
                ? t("{date}: term set to end on {end}", {
                    date: dayName(r.createdAt),
                    end: dayName(r.newEndDate),
                  })
                : t("{date}: changed to month to month", { date: dayName(r.createdAt) })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * INV-8: how often rent is billed. The rent stays the monthly amount; a
 * longer cycle bills its months together, starting after the months already
 * billed.
 */
function BillingCycle({
  lease,
  canChange,
  busy,
  onSave,
}: {
  lease: LeaseView;
  canChange: boolean;
  busy: boolean;
  onSave: (frequency: LeaseFrequency) => Promise<boolean>;
}) {
  const t = useT();
  const [choice, setChoice] = useState<LeaseFrequency>(lease.frequency ?? "monthly");
  const current = lease.frequency ?? "monthly";
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3">
      <span className="text-muted-foreground">
        {t("Billed: {how}", { how: t(FREQUENCY_WORD[current]) })}
      </span>
      {canChange && (
        <div className="flex items-center gap-2">
          <Select value={choice} onValueChange={(v) => setChoice(v as LeaseFrequency)}>
            <SelectTrigger className="h-8 w-40" aria-label={t("How often rent is billed")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LEASE_FREQUENCIES.map((f) => (
                <SelectItem key={f} value={f}>
                  {t(FREQUENCY_WORD[f])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            disabled={busy || choice === current}
            onClick={() => void onSave(choice)}
          >
            <T>{"Save"}</T>
          </Button>
        </div>
      )}
    </div>
  );
}
