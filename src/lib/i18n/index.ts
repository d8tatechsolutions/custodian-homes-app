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

export function translate(
  language: Language,
  text: string,
  vars?: Record<string, string | number>,
): string {
  const template = language === "sw" ? (SW[text] ?? text) : text;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match,
  );
}
