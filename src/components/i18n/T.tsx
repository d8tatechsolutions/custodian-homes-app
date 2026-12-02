"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/hooks/use-auth";
import { isLanguage } from "@/lib/i18n";
import { setLanguage, useLanguage, useT } from "@/lib/i18n/client";

/**
 * Translated text for server components: `<T>Find a home</T>`. Client
 * components use `useT()` instead.
 */
export function T({
  children,
  vars,
}: {
  children: string;
  vars?: Record<string, string | number>;
}) {
  const t = useT();
  return <>{t(children, vars)}</>;
}

/**
 * Keeps the page language in step: sets `<html lang>`, and when a signed-in
 * person's saved language differs from this browser's, uses the saved one.
 */
export function LanguageSync() {
  const language = useLanguage();
  const { user } = useAuth();
  const current = useRef(language);
  current.current = language;
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  // Only when the account's saved language arrives or changes.
  const saved = user?.language;
  useEffect(() => {
    if (isLanguage(saved) && saved !== current.current) setLanguage(saved);
  }, [saved]);
  return null;
}
