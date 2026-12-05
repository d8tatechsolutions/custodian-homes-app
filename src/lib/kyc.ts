import { z } from "zod";
import { isValidNationalId, normalizeNationalId } from "@/lib/phone";

/**
 * Identity & verification (KYC) in Settings (decision 2026-12-05). Pure module
 * shared by the server and the screens; the database side is `lib/kyc-service`.
 *
 * - ID number: moved here from sign-up and Profile. Optional for members,
 *   tenants and staff; owners, property managers, developers (role `admin`)
 *   and brokers need it to be verified. Once checked (an owner account pending
 *   or verified, a verified broker) it can't be changed here.
 * - Email and mobile: whether each is confirmed. Mobile numbers are not
 *   confirmed by code yet (no SMS), so they show as not confirmed.
 * - Documents: owner accounts' verification documents (`lib/verification`).
 * - Business: brokers' business profile, which stays on its own page.
 */

export const KYC_PAGE_KEYS = ["id", "contact", "documents", "business"] as const;
export type KycPageKey = (typeof KYC_PAGE_KEYS)[number];

/** Roles that must give an ID number to be verified. */
export const ID_NUMBER_NEEDED_ROLES = ["admin", "broker"] as const;

export function idNumberNeeded(role: string | null | undefined): boolean {
  return (ID_NUMBER_NEEDED_ROLES as readonly string[]).includes(role ?? "");
}

/** The KYC pages a role has, in the order they are listed. */
export function kycPagesFor(role: string | null | undefined): KycPageKey[] {
  const pages: KycPageKey[] = ["id", "contact"];
  if (role === "admin") pages.push("documents");
  if (role === "broker") pages.push("business");
  return pages;
}

/** The ID number form: empty clears it; anything else must be 4–32 letters or digits. */
export const idNumberInput = z.object({
  idNumber: z
    .string()
    .trim()
    .max(64)
    .refine(
      (value) => value === "" || isValidNationalId(normalizeNationalId(value)),
      "Enter a valid ID or passport number (4 to 32 letters or digits)",
    ),
});

/** "••••5678": the last 4 characters, for lists and summaries. */
export function maskIdNumber(value: string): string {
  const clean = value.trim();
  if (!clean) return "";
  return `••••${clean.slice(-4)}`;
}
