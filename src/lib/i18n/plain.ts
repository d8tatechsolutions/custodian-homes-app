/**
 * A translate function: English text (the key) plus `{name}` values. Shared
 * helpers that build words (floor names, unit types) take one, so callers pass
 * `useT()` for Kiswahili and everything else gets English via `plainText`.
 * Kept apart from the dictionary so these helpers don't load it.
 */
export type Translate = (text: string, vars?: Record<string, string | number>) => string;

export const plainText: Translate = (text, vars) =>
  vars
    ? text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match))
    : text;
