"use client";

import { Fragment, type ReactNode } from "react";
import { BRAND } from "@/lib/brand";
import { useLanguage, useT } from "@/lib/i18n/client";
import { formatDateIn } from "@/lib/i18n/dates";
import { LEGAL_UPDATED, type LegalDocs } from "@/lib/legal/types";

/** Plain text with `{email}` as a mail link and `{brand}` as the platform's name. */
function rich(text: string): ReactNode {
  return text.split(/(\{email\}|\{brand\})/).map((part, i) => {
    if (part === "{email}") {
      return (
        <a key={i} href={`mailto:${BRAND.emails.info}`} className="text-primary hover:underline">
          {BRAND.emails.info}
        </a>
      );
    }
    return <Fragment key={i}>{part === "{brand}" ? BRAND.name : part}</Fragment>;
  });
}

/**
 * Terms or Privacy in the reader's language (English, Kiswahili or Somali).
 * Pages render in English first, then switch like the rest of the site.
 */
export function LegalDocument({ docs }: { docs: LegalDocs }) {
  const language = useLanguage();
  const t = useT();
  const doc = docs[language] ?? docs.en;
  const updated = formatDateIn(language, new Date(`${LEGAL_UPDATED}T00:00:00Z`), {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
  return (
    <article lang={language} className="container max-w-3xl py-16 md:py-24">
      <p className="text-sm font-medium uppercase tracking-widest text-primary">{t("Legal")}</p>
      <h1 className="mt-2 break-words font-display text-3xl font-semibold tracking-tight md:text-5xl">
        {doc.title}
      </h1>
      <p className="mt-4 text-sm text-muted-foreground">
        {doc.updatedLabel}: <time dateTime={LEGAL_UPDATED}>{updated}</time>
      </p>

      <div className="mt-8 space-y-4 break-words text-muted-foreground">
        {doc.intro.map((p) => (
          <p key={p}>{rich(p)}</p>
        ))}
        {doc.sections.map((section) => (
          <section key={section.heading} className="space-y-3 pt-4">
            <h2 className="font-display text-xl font-semibold text-foreground">
              {section.heading}
            </h2>
            {section.body.map((block) =>
              Array.isArray(block) ? (
                <ul key={block.join("|")} className="list-disc space-y-1.5 pl-5">
                  {block.map((item) => (
                    <li key={item}>{rich(item)}</li>
                  ))}
                </ul>
              ) : (
                <p key={block}>{rich(block)}</p>
              ),
            )}
          </section>
        ))}
      </div>
    </article>
  );
}
