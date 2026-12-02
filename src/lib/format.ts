import { formatDateIn, getScreenLanguage } from "@/lib/i18n/dates";
import { plainText, type Translate } from "@/lib/i18n/plain";
import { PERIOD_REGEX } from "@/lib/invoicing";

export const formatDate = (
  input?: string | number | Date | null,
  options?: Intl.DateTimeFormatOptions,
): string => {
  if (!input) return "—";
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);
  // In the language the screen is showing (see setScreenLanguage).
  return formatDateIn(
    getScreenLanguage(),
    date,
    options ?? { year: "numeric", month: "short", day: "numeric" },
  );
};

export const formatDateTime = (input?: string | number | Date | null): string => {
  if (!input) return "—";
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);
  return formatDateIn(getScreenLanguage(), date, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const KES_FORMATTER = new Intl.NumberFormat("en-KE", {
  style: "currency",
  currency: "KES",
  maximumFractionDigits: 0,
});

/**
 * Formats a shilling amount for display (`"Ksh 5,000"`). The `en-KE` currency
 * format separates the symbol with a non-breaking space; it is normalised to a
 * regular space so money text stays searchable, copyable and comparable.
 */
export const formatKES = (value: number): string =>
  KES_FORMATTER.format(value).replace(/\u00a0/g, " ");

export const relativeTime = (
  input?: string | number | Date | null,
  t: Translate = plainText,
): string => {
  if (!input) return "—";
  const timestamp = new Date(input).getTime();
  if (Number.isNaN(timestamp)) return String(input);
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return t("Just now");
  if (minutes < 60) return t(minutes === 1 ? "{n} minute ago" : "{n} minutes ago", { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t(hours === 1 ? "{n} hour ago" : "{n} hours ago", { n: hours });
  const days = Math.round(hours / 24);
  if (days < 7) return t(days === 1 ? "{n} day ago" : "{n} days ago", { n: days });
  return formatDate(input);
};

export const toISODate = (date: Date): string => date.toISOString().slice(0, 10);

const PERIOD_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Maps a `"YYYY-MM"` period to a short label, e.g. `"2026-09"` -> `"Sep 2026"`.
 * A manual month array keeps the output identical on every runtime (Intl
 * short-month output varies by ICU/CLDR version, e.g. "Sep" vs "Sept").
 */
export const formatPeriod = (period: string): string => {
  if (!PERIOD_REGEX.test(period)) return period;
  const [year, month] = period.split("-").map(Number);
  return `${PERIOD_MONTHS[month - 1]} ${year}`;
};
