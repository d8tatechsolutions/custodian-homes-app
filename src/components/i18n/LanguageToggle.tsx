"use client";

import { useAuth } from "@/hooks/use-auth";
import { LANGUAGES, type Language } from "@/lib/i18n";
import { setLanguage, useLanguage } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/**
 * EN | SW | SO switch. Signed out it is remembered in this browser; signed in
 * it is also saved to the account (Settings → Language does the same).
 */
const NAMES: Record<Language, string> = { en: "English", sw: "Kiswahili", so: "Af-Soomaali" };

export function LanguageToggle({ className }: { className?: string }) {
  const language = useLanguage();
  const { user } = useAuth();
  const choose = (next: Language) => {
    if (next === language) return;
    setLanguage(next);
    if (user) {
      void fetch("/api/v1/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: next }),
      }).catch(() => undefined);
    }
  };
  return (
    <fieldset
      className={cn(
        "inline-flex min-w-0 rounded-full border border-border p-0.5 text-xs",
        className,
      )}
    >
      <legend className="sr-only">Language / Lugha / Luqadda</legend>
      {LANGUAGES.map((code) => (
        <button
          key={code}
          type="button"
          aria-pressed={language === code}
          aria-label={NAMES[code]}
          onClick={() => choose(code)}
          className={cn(
            "min-h-8 rounded-full px-2 font-medium uppercase transition-colors",
            language === code
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {code}
        </button>
      ))}
    </fieldset>
  );
}
