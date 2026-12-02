import type { Language } from "@/lib/i18n";

/**
 * Dates in the reader's language. Browsers ship Kiswahili and English date
 * names but not Somali, so Somali month and weekday names are filled in here.
 */
const SO_MONTHS = [
  "Janaayo",
  "Febraayo",
  "Maarso",
  "Abriil",
  "May",
  "Juun",
  "Luuliyo",
  "Ogost",
  "Sebtembar",
  "Oktoobar",
  "Nofembar",
  "Diseembar",
];
const SO_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Lul",
  "Ogs",
  "Seb",
  "Okt",
  "Nof",
  "Dis",
];
const SO_DAYS = ["Axad", "Isniin", "Talaado", "Arbaco", "Khamiis", "Jimce", "Sabti"];
const SO_DAYS_SHORT = ["Axd", "Isn", "Tal", "Arb", "Kha", "Jim", "Sab"];

function somali(date: Date, options: Intl.DateTimeFormatOptions): string {
  const parts = new Intl.DateTimeFormat("en-GB", { ...options, hour12: false }).formatToParts(date);
  // Read the real day/month in the requested time zone, then swap the names.
  const numeric = new Intl.DateTimeFormat("en-GB", {
    timeZone: options.timeZone,
    month: "numeric",
    weekday: "short",
  }).formatToParts(date);
  const month = Number(numeric.find((p) => p.type === "month")?.value ?? "1") - 1;
  const weekdayEn = numeric.find((p) => p.type === "weekday")?.value ?? "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekdayEn);
  return parts
    .map((p) => {
      if (p.type === "month" && Number.isNaN(Number(p.value))) {
        return options.month === "long" ? SO_MONTHS[month] : SO_MONTHS_SHORT[month];
      }
      if (p.type === "weekday" && weekday >= 0) {
        return options.weekday === "long" ? SO_DAYS[weekday] : SO_DAYS_SHORT[weekday];
      }
      return p.value;
    })
    .join("");
}

/** A date (and time, when the options ask for it) in this language. */
export function formatDateIn(
  language: Language,
  date: Date,
  options: Intl.DateTimeFormatOptions,
): string {
  const hasTime = options.hour !== undefined || options.minute !== undefined;
  if (language === "so") return somali(date, options);
  // English keeps the reader's own browser format, as before.
  const locale = language === "sw" ? "sw-KE" : undefined;
  return hasTime ? date.toLocaleString(locale, options) : date.toLocaleDateString(locale, options);
}

/**
 * The language screens are rendering in, for helpers that format dates
 * without being handed one (`formatDate`). `useT()` records it while it
 * renders: English during the server render and hydration, then the reader's
 * language, so the first client render always matches the server's HTML.
 */
let screenLanguage: Language = "en";
export function setScreenLanguage(language: Language): void {
  screenLanguage = typeof window === "undefined" ? "en" : language;
}
export function getScreenLanguage(): Language {
  return typeof window === "undefined" ? "en" : screenLanguage;
}
