/** A country's name in a language ("KE" → "Kenya"); the code when there is no name. */
export function countryName(code: string, language = "en"): string {
  if (!code) return "";
  try {
    return new Intl.DisplayNames([language, "en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
