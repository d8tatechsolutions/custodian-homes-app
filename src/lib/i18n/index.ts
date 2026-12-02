import { plainText, type Translate } from "@/lib/i18n/plain";
import { SW } from "@/lib/i18n/sw";

/**
 * English and Kiswahili (decision 2026-12-01). The English text is the key:
 * `translate("sw", "Find a home")` looks it up in the Kiswahili dictionary and
 * falls back to the English when a string is not translated yet, so nothing is
 * ever blank. `{name}` placeholders are filled from `vars`.
 */
export const LANGUAGES = ["en", "sw"] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_COOKIE = "ch-lang";

export function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "sw";
}

/**
 * Text already built with a number in it (floor names from older code paths,
 * "Floor 3", "Basement 1") still translates: the number is matched back into
 * its dictionary key.
 */
const PATTERNS: [RegExp, string][] = [
  [/^Floor (\d+)$/, "Floor {n}"],
  [/^Basement (\d+)$/, "Basement {n}"],
  // Time-ago text from relativeTime, shown through <T>.
  [/^(\d+) minute ago$/, "{n} minute ago"],
  [/^(\d+) minutes ago$/, "{n} minutes ago"],
  [/^(\d+) hour ago$/, "{n} hour ago"],
  [/^(\d+) hours ago$/, "{n} hours ago"],
  [/^(\d+) day ago$/, "{n} day ago"],
  [/^(\d+) days ago$/, "{n} days ago"],
];

function lookup(text: string): string | undefined {
  const exact = SW[text];
  if (exact !== undefined) return exact;
  for (const [pattern, key] of PATTERNS) {
    const m = text.match(pattern);
    const template = m ? SW[key] : undefined;
    if (template) return template.replace("{n}", m?.[1] ?? "");
  }
  return undefined;
}

export function translate(
  language: Language,
  text: string,
  vars?: Record<string, string | number>,
): string {
  const template = language === "sw" ? (lookup(text) ?? text) : text;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match,
  );
}

/** The visitor's language from a Cookie header (`ch-lang`), English when unset. */
export function languageFromCookieHeader(header: string | null | undefined): Language {
  const match = (header ?? "").match(/(?:^|;\s*)ch-lang=([^;]+)/);
  const value = match ? decodeURIComponent(match[1]) : "";
  return isLanguage(value) ? value : "en";
}

/** A saved account language, else the visitor's cookie, else English. */
export function preferredLanguage(saved: unknown, cookieHeader?: string | null): Language {
  return isLanguage(saved) ? saved : languageFromCookieHeader(cookieHeader);
}

/** A translator for one reader (English when not known); its language travels with it. */
export function translatorFor(language?: Language | null): Translate {
  if (!language || language === "en") return plainText;
  const t: Translate = (text, vars) => translate(language, text, vars);
  translatorLanguage.set(t, language);
  return t;
}
const translatorLanguage = new WeakMap<Translate, Language>();
/** The language a translator writes in (English for plainText). */
export function languageOfTranslator(t: Translate): Language {
  return translatorLanguage.get(t) ?? "en";
}
