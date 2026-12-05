"use client";

import { CalendarClock, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Language } from "@/lib/i18n";
import { useLanguage, useT } from "@/lib/i18n/client";
import { formatDateIn } from "@/lib/i18n/dates";
import { isUserFacingError } from "@/lib/public-error";
import { cn } from "@/lib/utils";

interface Slot {
  startsAt: string;
  free: boolean;
}

const localeOf = (language: Language) => language;

/** A date's label in the reader's language, e.g. "Tue 9 Dec". */
function dayLabel(date: string, locale: Language) {
  const d = new Date(`${date}T12:00:00+03:00`);
  return {
    weekday: formatDateIn(locale, d, { weekday: "short", timeZone: "Africa/Nairobi" }),
    day: formatDateIn(locale, d, {
      day: "numeric",
      month: "short",
      timeZone: "Africa/Nairobi",
    }),
  };
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Nairobi",
  });
}

/**
 * Pick a day and a free 30-minute slot to visit a vacant unit (signed-in
 * tenants only). Taken times can't be chosen; if one is taken while choosing,
 * the server refuses it and the slots refresh.
 */
export function ScheduleVisitDialog({
  open,
  onOpenChange,
  propertyId,
  propertyTitle,
  unit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  propertyId: string;
  propertyTitle: string;
  unit: { id: string; name: string } | null;
}) {
  const t = useT();
  const locale = localeOf(useLanguage());
  const [dates, setDates] = useState<string[]>([]);
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [picked, setPicked] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<string | null>(null);

  const query = useCallback(
    (day?: string) => {
      const params = new URLSearchParams({ propertyId });
      if (unit) params.set("unitId", unit.id);
      if (day) params.set("date", day);
      return `/api/v1/visits/slots?${params.toString()}`;
    },
    [propertyId, unit],
  );

  const loadDay = useCallback(
    async (day: string) => {
      setDate(day);
      setPicked("");
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(query(day));
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || t("Could not load times"));
        setSlots(body.data.slots ?? []);
      } catch (e) {
        setError(isUserFacingError(e) ? e.message : t("Could not load times"));
        setSlots([]);
      } finally {
        setLoading(false);
      }
    },
    [query, t],
  );

  useEffect(() => {
    if (!open) return;
    setBooked(null);
    setNote("");
    setPicked("");
    setLoading(true);
    setError(null);
    fetch(query())
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || t("Could not load times"));
        const list: string[] = body.data.dates ?? [];
        setDates(list);
        if (list[0]) void loadDay(list[0]);
        else setLoading(false);
      })
      .catch((e) => {
        setError(isUserFacingError(e) ? e.message : t("Could not load times"));
        setLoading(false);
      });
  }, [open, query, loadDay, t]);

  const book = async () => {
    if (!picked || booking) return;
    setBooking(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/visits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          unitId: unit?.id ?? "",
          startsAt: picked,
          note: note.trim(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || t("Could not book the visit"));
        // Someone may have just taken it: show the times as they are now.
        if (res.status === 409 && date) void loadDay(date);
        return;
      }
      setBooked(picked);
      toast.success(t("Visit booked"));
    } finally {
      setBooking(false);
    }
  };

  const free = slots.filter((s) => s.free).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-xl">
            <CalendarClock className="h-5 w-5 text-primary" />
            {t("Schedule a visit")}
          </DialogTitle>
          <DialogDescription>
            {unit
              ? t("Unit {name} at {title}", { name: unit.name, title: propertyTitle })
              : propertyTitle}
          </DialogDescription>
        </DialogHeader>

        {booked ? (
          <div className="space-y-4 py-2 text-center">
            <p className="text-sm">
              {t("Your visit is booked for {day} at {time}.", {
                day: formatDateIn(locale, new Date(booked), {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  timeZone: "Africa/Nairobi",
                }),
                time: timeLabel(booked),
              })}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("We've told the person showing you around. You'll get a reminder the day before.")}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
              <Button asChild className="rounded-full">
                <Link href="/dashboard/tenant/visits">{t("My visits")}</Link>
              </Button>
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => onOpenChange(false)}
              >
                {t("Close")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {dates.length > 0 && (
              <div>
                <Label className="mb-2 block">{t("Day")}</Label>
                <div
                  className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
                  role="listbox"
                  aria-label={t("Day")}
                >
                  {dates.map((d) => {
                    const label = dayLabel(d, locale);
                    return (
                      <button
                        key={d}
                        type="button"
                        role="option"
                        aria-selected={d === date}
                        onClick={() => void loadDay(d)}
                        className={cn(
                          "flex min-w-16 shrink-0 flex-col items-center rounded-xl border px-3 py-2 text-xs transition-colors",
                          d === date
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card hover:bg-muted",
                        )}
                      >
                        <span className="font-medium capitalize">{label.weekday}</span>
                        <span>{label.day}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <Label className="mb-2 block">{t("Time")}</Label>
              {loading ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> {t("Loading times…")}
                </p>
              ) : dates.length === 0 && !error ? (
                <p className="text-sm text-muted-foreground">
                  {t("No visiting times in the next 30 days.")}
                </p>
              ) : free === 0 && !error ? (
                <p className="text-sm text-muted-foreground">
                  {t("No free times this day. Try another day.")}
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {slots.map((s) => (
                    <button
                      key={s.startsAt}
                      type="button"
                      disabled={!s.free}
                      aria-pressed={picked === s.startsAt}
                      onClick={() => setPicked(s.startsAt)}
                      className={cn(
                        "rounded-lg border px-2 py-2 text-sm tabular-nums transition-colors",
                        !s.free &&
                          "cursor-not-allowed border-dashed text-muted-foreground/50 line-through",
                        s.free &&
                          picked === s.startsAt &&
                          "border-primary bg-primary text-primary-foreground",
                        s.free && picked !== s.startsAt && "border-border hover:bg-muted",
                      )}
                    >
                      {timeLabel(s.startsAt)}
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                {t("Times are East Africa Time. Each visit is 30 minutes.")}
              </p>
            </div>

            <div>
              <Label htmlFor="visit-note">{t("Note for the host (optional)")}</Label>
              <Textarea
                id="visit-note"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("Anything they should know before you come…")}
              />
            </div>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {t(error)}
              </p>
            )}

            <DialogFooter>
              <Button
                className="w-full rounded-full"
                disabled={!picked || booking}
                onClick={() => void book()}
              >
                {booking && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {picked ? t("Book {time}", { time: timeLabel(picked) }) : t("Choose a time")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
