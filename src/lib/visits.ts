/**
 * Visit scheduling rules (decisions 2026-12-02), shared by the API and tests.
 * Times are East Africa Time (UTC+3, no daylight saving): a property's visiting
 * hours are local, every visit is stored in UTC.
 */

export const VISIT_MINUTES = 30;
/** Book at least this long before the visit. */
export const VISIT_MIN_LEAD_MS = 2 * 60 * 60 * 1000;
/** …and at most this far ahead. */
export const VISIT_MAX_AHEAD_DAYS = 30;
/** Upcoming visits a tenant may hold at once (one per unit). */
export const VISIT_MAX_UPCOMING = 3;
/** A successful visit reserves the unit for this long, then it returns to the market. */
export const RESERVATION_DAYS = 7;

const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

export interface VisitHours {
  /** 0 = Sunday … 6 = Saturday. */
  days: number[];
  /** "HH:MM", local time. */
  from: string;
  to: string;
}

export const DEFAULT_VISIT_HOURS: VisitHours = {
  days: [1, 2, 3, 4, 5, 6],
  from: "09:00",
  to: "17:00",
};

// On the hour or half hour only: every visit then starts on one shared
// 30-minute grid, so two visits overlap only if they start together, which the
// unique indexes on Visit forbid. No overlap can slip between two grids.
const HHMM = /^([01]\d|2[0-3]):(00|30)$/;

export function isValidVisitHours(hours: unknown): hours is VisitHours {
  if (!hours || typeof hours !== "object") return false;
  const h = hours as Record<string, unknown>;
  if (!Array.isArray(h.days) || h.days.length > 7) return false;
  if (!h.days.every((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))
    return false;
  if (typeof h.from !== "string" || typeof h.to !== "string") return false;
  if (!HHMM.test(h.from) || !HHMM.test(h.to)) return false;
  return minutesOf(h.to) - minutesOf(h.from) >= VISIT_MINUTES;
}

export function visitHoursOf(saved: unknown): VisitHours {
  return isValidVisitHours(saved)
    ? { days: [...new Set(saved.days)].sort(), from: saved.from, to: saved.to }
    : DEFAULT_VISIT_HOURS;
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** "YYYY-MM-DD" for a moment, in EAT. */
export function localDate(at: Date): string {
  return new Date(at.getTime() + EAT_OFFSET_MS).toISOString().slice(0, 10);
}

/** All slot start times (UTC) on a local date within the property's hours. */
export function slotsOn(date: string, hours: VisitHours): Date[] {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return [];
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const localMidnightUtc = Date.UTC(y, mo, d) - EAT_OFFSET_MS;
  const weekday = new Date(Date.UTC(y, mo, d)).getUTCDay();
  if (!hours.days.includes(weekday)) return [];
  const out: Date[] = [];
  for (
    let min = minutesOf(hours.from);
    min + VISIT_MINUTES <= minutesOf(hours.to);
    min += VISIT_MINUTES
  ) {
    out.push(new Date(localMidnightUtc + min * 60_000));
  }
  return out;
}

/** Whether a start time is a real slot of these hours, inside the booking window. */
export function isBookableStart(startsAt: Date, hours: VisitHours, now = new Date()): boolean {
  if (Number.isNaN(startsAt.getTime())) return false;
  if (startsAt.getTime() < now.getTime() + VISIT_MIN_LEAD_MS) return false;
  if (startsAt.getTime() > now.getTime() + VISIT_MAX_AHEAD_DAYS * DAY_MS) return false;
  return slotsOn(localDate(startsAt), hours).some((s) => s.getTime() === startsAt.getTime());
}

/** Local dates a tenant can pick from, today first. */
export function bookableDates(hours: VisitHours, now = new Date()): string[] {
  const out: string[] = [];
  for (let i = 0; i <= VISIT_MAX_AHEAD_DAYS; i++) {
    const date = localDate(new Date(now.getTime() + i * DAY_MS));
    if (slotsOn(date, hours).some((s) => isBookableStart(s, hours, now))) out.push(date);
  }
  return out;
}

/** A unit is off the market while its reservation is running. */
export function isReserved(
  unit: { reservedUntil?: Date | string | null },
  now = new Date(),
): boolean {
  return Boolean(unit.reservedUntil && new Date(unit.reservedUntil).getTime() > now.getTime());
}

/** Mongo filter for units on the market (not reserved right now). */
export function notReservedFilter(now = new Date()) {
  return { $or: [{ reservedUntil: null }, { reservedUntil: { $lte: now } }] };
}
