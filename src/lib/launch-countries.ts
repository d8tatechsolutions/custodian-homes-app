import type { SignupChoice } from "@/lib/roles";

/**
 * Launch countries (client decision 2026-12-10): Custodian Homes opens for
 * business in Kenya and Somalia. Owner, Property manager, Developer and Broker
 * accounts need a Kenyan (+254) or Somali (+252) mobile number; everyone else
 * sees "Coming soon to your country" and may leave an email. Members (people
 * renting or buying) sign up from anywhere, and anyone may browse. Properties,
 * homes for sale and projects are placed only in these countries for now.
 */
export const LAUNCH_COUNTRIES = [
  { code: "KE", dial: "+254", name: "Kenya" },
  { code: "SO", dial: "+252", name: "Somalia" },
] as const;

export type LaunchCountryCode = (typeof LAUNCH_COUNTRIES)[number]["code"];

export const LAUNCH_COUNTRY_CODES = LAUNCH_COUNTRIES.map((c) => c.code) as LaunchCountryCode[];

export const COMING_SOON_CODE = "coming_soon";
export const COMING_SOON_MESSAGE =
  "Custodian Homes is coming soon to your country. Business accounts open in Kenya and Somalia first.";

export function isLaunchCountry(code: unknown): code is LaunchCountryCode {
  return typeof code === "string" && (LAUNCH_COUNTRY_CODES as string[]).includes(code);
}

/** A stored E.164 number from Kenya or Somalia. */
export function isLaunchPhone(phone: unknown): boolean {
  if (typeof phone !== "string") return false;
  return LAUNCH_COUNTRIES.some((c) => phone.startsWith(c.dial));
}

export function isLaunchDial(dial: unknown): boolean {
  return typeof dial === "string" && LAUNCH_COUNTRIES.some((c) => c.dial === dial);
}

/** Sign-up choices that open a business account (everything except Member). */
export function isBusinessChoice(choice: SignupChoice | "admin"): boolean {
  return choice !== "member";
}

export function launchCountryName(code: string): string {
  return LAUNCH_COUNTRIES.find((c) => c.code === code)?.name ?? "";
}
