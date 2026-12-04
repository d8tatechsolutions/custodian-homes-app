import type { Language } from "@/lib/i18n";

/**
 * A legal page in one language. Paragraphs are plain text; a string array is a
 * bulleted list. `{email}` becomes a link to the contact address and `{brand}`
 * the platform's name.
 */
export interface LegalDoc {
  title: string;
  /** "Last updated" label, in this language. */
  updatedLabel: string;
  intro: string[];
  sections: { heading: string; body: (string | string[])[] }[];
}

export type LegalDocs = Record<Language, LegalDoc>;

/** Date the current Terms and Privacy Policy took effect (decision 2026-12-02). */
export const LEGAL_UPDATED = "2026-12-04";
