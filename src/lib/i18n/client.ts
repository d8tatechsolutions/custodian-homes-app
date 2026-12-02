"use client";

import { useCallback, useSyncExternalStore } from "react";
import { isLanguage, LANGUAGE_COOKIE, type Language, translate } from "@/lib/i18n";
import { setScreenLanguage } from "@/lib/i18n/dates";

const EVENT = "ch-language-changed";

function readCookie(): Language {
  if (typeof document === "undefined") return "en";
  const match = document.cookie.match(new RegExp(`(?:^|; )${LANGUAGE_COOKIE}=([^;]*)`));
  const value = match ? decodeURIComponent(match[1]) : "";
  return isLanguage(value) ? value : "en";
}

/** Saves the language for this browser (a year) and updates every open screen. */
export function setLanguage(language: Language): void {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: a plain preference cookie, read by the client only
  document.cookie = `${LANGUAGE_COOKIE}=${language}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  document.documentElement.lang = language;
  window.dispatchEvent(new CustomEvent(EVENT));
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}

/** The visitor's language. Pages are rendered in English first, then switch. */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, readCookie, () => "en");
}

/** `t("Find a home")` in the visitor's language (English when not translated). */
export function useT() {
  const language = useLanguage();
  // Dates formatted while this screen renders follow its language.
  setScreenLanguage(language);
  return useCallback(
    (text: string, vars?: Record<string, string | number>) => translate(language, text, vars),
    [language],
  );
}
