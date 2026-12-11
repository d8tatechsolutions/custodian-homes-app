"use client";

import { CalendarClock, Loader2, MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { LoadError } from "@/components/common/LoadError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { eatDay, VisitCalendar } from "@/components/visits/VisitCalendar";
import { useProperties } from "@/hooks/use-properties";
import { formatDate } from "@/lib/format";
import type { Language } from "@/lib/i18n";
import { useLanguage, useT } from "@/lib/i18n/client";
import { formatDateIn } from "@/lib/i18n/dates";
import { isUserFacingError } from "@/lib/public-error";
import { cn } from "@/lib/utils";

export interface VisitRow {
  id: string;
  propertyId: string;
  propertyTitle: string;
  location: string;
  unitId: string;
  unitName: string;
  startsAt: string;
  endsAt: string;
  status: "booked" | "cancelled" | "completed";
  outcome: "successful" | "not-interested" | "no-show" | null;
  note: string;
  cancelReason: string;
  reservedUntil: string | null;
  tenant: { name: string; phone: string };
  host: { name: string; phone: string };
  isHost: boolean;
}

const localeOf = (language: Language) => language;
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Nairobi",
  });

const OUTCOME_LABELS = {
  successful: "Successful",
  "not-interested": "Not interested",
  "no-show": "Didn't come",
} as const;

/**
 * Visits: a tenant's own (book from a property page, cancel here), or the ones
 * a staff member hosts or whose properties they run (cancel with a reason,
 * record the outcome, reserve the unit after a successful visit).
 */
export function VisitsView({ mode }: { mode: "tenant" | "staff" }) {
  const t = useT();
  const locale = localeOf(useLanguage());
  const [when, setWhen] = useState<"upcoming" | "past">("upcoming");
  const [view, setView] = useState<"list" | "calendar">("list");
  const [day, setDay] = useState("");
  const [rows, setRows] = useState<VisitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<VisitRow | null>(null);
  const [completing, setCompleting] = useState<VisitRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/visits?when=${when}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not load visits");
      setRows(body.data ?? []);
    } catch (e) {
      setError(isUserFacingError(e) ? e.message : "Could not load visits");
    } finally {
      setLoading(false);
    }
  }, [when]);

  useEffect(() => {
    void load();
  }, [load]);

  // Group by local day for a calm schedule.
  const shown =
    view === "calendar" && day ? rows.filter((row) => eatDay(row.startsAt) === day) : rows;
  const groups = shown.reduce<Record<string, VisitRow[]>>((acc, row) => {
    const key = formatDateIn(locale, new Date(row.startsAt), {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "Africa/Nairobi",
    });
    if (!acc[key]) acc[key] = [];
    acc[key].push(row);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border bg-card p-1">
          {(["upcoming", "past"] as const).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={when === w}
              onClick={() => setWhen(w)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-medium",
                when === w
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              {t(w === "upcoming" ? "Upcoming" : "Past")}
            </button>
          ))}
        </div>
        {mode === "staff" && (
          <div className="inline-flex rounded-xl border border-border bg-card p-1">
            {(["list", "calendar"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium",
                  view === v
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                {t(v === "list" ? "List" : "Calendar")}
              </button>
            ))}
          </div>
        )}
        {mode === "tenant" && (
          <Button asChild variant="outline" size="sm" className="rounded-full">
            <Link href="/properties?view=units">{t("Find a unit to visit")}</Link>
          </Button>
        )}
      </div>

      {mode === "staff" && view === "calendar" && !loading && !error && (
        <VisitCalendar visits={rows} day={day} onDay={setDay} />
      )}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> {t("Loading visits…")}
        </p>
      ) : error ? (
        <LoadError message={error} />
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center">
          <CalendarClock className="mx-auto mb-3 h-8 w-8 text-muted-foreground/60" />
          <p className="font-display text-lg">
            {t(when === "upcoming" ? "No upcoming visits" : "No past visits")}
          </p>
          {mode === "tenant" && when === "upcoming" && (
            <p className="mt-1 text-sm text-muted-foreground">
              {t("Open a home on Find a Home and choose Schedule a visit on a unit.")}
            </p>
          )}
        </div>
      ) : (
        Object.entries(groups).map(([day, list]) => (
          <section key={day} className="space-y-2">
            <h2 className="text-sm font-semibold capitalize text-muted-foreground">{day}</h2>
            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
              {list.map((v) => {
                const other = mode === "tenant" ? v.host : v.tenant;
                const started = new Date(v.startsAt).getTime() <= Date.now();
                return (
                  <li
                    key={v.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium">
                        <span className="tabular-nums">{time(v.startsAt)}</span> ·{" "}
                        {v.unitName ? t("Unit {name}", { name: v.unitName }) : t("Whole property")}{" "}
                        ·{" "}
                        <Link href={`/properties/${v.propertyId}`} className="hover:underline">
                          {v.propertyTitle}
                        </Link>
                      </p>
                      {v.location && (
                        <p className="flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" /> {v.location}
                        </p>
                      )}
                      <p className="text-sm text-muted-foreground">
                        {t(mode === "tenant" ? "Shown around by {name}" : "Visitor: {name}", {
                          name: other.name || "—",
                        })}
                        {other.phone && (
                          <a
                            href={`tel:${other.phone}`}
                            className="ml-2 inline-flex items-center gap-1 text-primary"
                          >
                            <Phone className="h-3 w-3" /> {other.phone}
                          </a>
                        )}
                      </p>
                      {v.note && <p className="text-xs text-muted-foreground">“{v.note}”</p>}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {v.status === "cancelled" && (
                          <Badge variant="outline">
                            {t("Cancelled")}
                            {v.cancelReason ? ` · ${v.cancelReason}` : ""}
                          </Badge>
                        )}
                        {v.status === "completed" && v.outcome && (
                          <Badge variant="outline">{t(OUTCOME_LABELS[v.outcome])}</Badge>
                        )}
                        {v.reservedUntil && (
                          <Badge className="border-transparent bg-primary text-primary-foreground">
                            {t("Reserved until {date}", { date: formatDate(v.reservedUntil) })}
                          </Badge>
                        )}
                        {mode === "staff" && v.isHost && v.status === "booked" && (
                          <Badge variant="secondary">{t("You host")}</Badge>
                        )}
                      </div>
                    </div>
                    {v.status === "booked" && (
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {mode === "staff" && started && (
                          <Button
                            size="sm"
                            className="rounded-full"
                            onClick={() => setCompleting(v)}
                          >
                            {t("Record outcome")}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          onClick={() => setCancelling(v)}
                        >
                          {t("Cancel visit")}
                        </Button>
                      </div>
                    )}
                    {mode === "tenant" && v.reservedUntil && (
                      <Button asChild size="sm" className="shrink-0 rounded-full">
                        <Link href={`/properties/${v.propertyId}`}>{t("Apply now")}</Link>
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      <CancelDialog
        key={cancelling?.id ?? "none"}
        visit={cancelling}
        staff={mode === "staff"}
        onClose={() => setCancelling(null)}
        onDone={() => void load()}
      />
      <OutcomeDialog
        key={completing?.id ?? "none"}
        visit={completing}
        onClose={() => setCompleting(null)}
        onDone={() => void load()}
      />
      {mode === "staff" && <VisitHoursCard />}
    </div>
  );
}

async function patchVisit(id: string, body: unknown) {
  const res = await fetch(`/api/v1/visits/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Could not update the visit");
  return data;
}

function CancelDialog({
  visit,
  staff,
  onClose,
  onDone,
}: {
  visit: VisitRow | null;
  staff: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (!visit) return null;
  const submit = async () => {
    setBusy(true);
    try {
      await patchVisit(visit.id, { action: "cancel", reason: reason.trim() });
      toast.success(t("Visit cancelled"));
      onClose();
      onDone();
    } catch (e) {
      toast.error(isUserFacingError(e) ? t(e.message) : t("Could not update the visit"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Cancel this visit?")}</DialogTitle>
          <DialogDescription>
            {t(
              staff
                ? "The visitor is told, with your reason."
                : "The host is told and the time opens up for others.",
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="cancel-reason">{t(staff ? "Reason" : "Reason (optional)")}</Label>
          <Textarea
            id="cancel-reason"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("e.g. Something came up — please book another time")}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t("Keep it")}
          </Button>
          <Button
            variant="destructive"
            disabled={busy || (staff && reason.trim().length === 0)}
            onClick={() => void submit()}
          >
            {t("Cancel visit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OutcomeDialog({
  visit,
  onClose,
  onDone,
}: {
  visit: VisitRow | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const [outcome, setOutcome] = useState<"successful" | "not-interested" | "no-show">("successful");
  const [reserve, setReserve] = useState(true);
  const [busy, setBusy] = useState(false);
  if (!visit) return null;
  const submit = async () => {
    setBusy(true);
    try {
      const res = await patchVisit(visit.id, {
        action: "complete",
        outcome,
        reserve: outcome === "successful" && reserve && Boolean(visit.unitId),
      });
      toast.success(
        res.data?.reservedUntil
          ? t("Unit reserved until {date}", { date: formatDate(res.data.reservedUntil) })
          : t("Visit recorded"),
      );
      onClose();
      onDone();
    } catch (e) {
      toast.error(isUserFacingError(e) ? t(e.message) : t("Could not update the visit"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("How did the visit go?")}</DialogTitle>
          <DialogDescription>
            {visit.unitName ? t("Unit {name}", { name: visit.unitName }) : ""} ·{" "}
            {visit.propertyTitle}
          </DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          <legend className="sr-only">{t("Outcome")}</legend>
          {(Object.keys(OUTCOME_LABELS) as (keyof typeof OUTCOME_LABELS)[]).map((key) => (
            <label
              key={key}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm",
                outcome === key ? "border-primary bg-primary/5" : "border-border",
              )}
            >
              <input
                type="radio"
                name="outcome"
                value={key}
                checked={outcome === key}
                onChange={() => setOutcome(key)}
                className="accent-[hsl(var(--primary))]"
              />
              {t(OUTCOME_LABELS[key])}
            </label>
          ))}
        </fieldset>
        {outcome === "successful" && visit.unitId && (
          <div className="flex items-start gap-3 rounded-xl bg-muted/50 p-3">
            <Switch
              id="reserve-unit"
              checked={reserve}
              onCheckedChange={(v) => setReserve(Boolean(v))}
            />
            <Label htmlFor="reserve-unit" className="text-sm font-normal leading-relaxed">
              {t(
                "Take the unit off the market for this tenant for 7 days. Other upcoming visits to it are cancelled and their visitors told.",
              )}
            </Label>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t("Cancel")}
          </Button>
          <Button disabled={busy} onClick={() => void submit()}>
            {t("Save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Weekly visiting hours, per property the staff member runs. */
function VisitHoursCard() {
  const t = useT();
  const { properties } = useProperties();
  const [propertyId, setPropertyId] = useState("");
  const [days, setDays] = useState<number[]>([]);
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("17:00");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!propertyId && properties[0]) setPropertyId(properties[0]._id);
  }, [properties, propertyId]);

  useEffect(() => {
    if (!propertyId) return;
    fetch(`/api/v1/properties/${propertyId}/visit-hours`)
      .then((r) => r.json())
      .then((body) => {
        if (!body?.data) return;
        setDays(body.data.days);
        setFrom(body.data.from);
        setTo(body.data.to);
      })
      .catch(() => undefined);
  }, [propertyId]);

  if (properties.length === 0) return null;

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/properties/${propertyId}/visit-hours`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days, from, to }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save");
      toast.success(t("Visiting hours saved"));
    } catch (e) {
      toast.error(isUserFacingError(e) ? t(e.message) : t("Could not save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div>
        <h2 className="font-display text-lg font-semibold">{t("Visiting hours")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("Tenants can book 30-minute visits in these hours (East Africa Time).")}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <Label>{t("Property")}</Label>
          <Select value={propertyId} onValueChange={setPropertyId}>
            <SelectTrigger aria-label={t("Property")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {properties.map((p) => (
                <SelectItem key={p._id} value={p._id}>
                  {p.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="visit-from">{t("Opens")}</Label>
            <Input
              id="visit-from"
              type="time"
              step={1800}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="visit-to">{t("Closes")}</Label>
            <Input
              id="visit-to"
              type="time"
              step={1800}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
        </div>
      </div>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-2 text-sm font-medium">{t("Days")}</legend>
        {DAY_NAMES.map((name, i) => (
          <label key={name} htmlFor={`visit-day-${i}`} className="flex items-center gap-2 text-sm">
            <Checkbox
              id={`visit-day-${i}`}
              checked={days.includes(i)}
              onChange={(e) =>
                setDays((d) =>
                  e.target.checked ? [...new Set([...d, i])] : d.filter((x) => x !== i),
                )
              }
            />
            {t(name)}
          </label>
        ))}
      </fieldset>
      <Button
        className="rounded-full"
        disabled={busy || days.length === 0}
        onClick={() => void save()}
      >
        {t("Save visiting hours")}
      </Button>
    </section>
  );
}
