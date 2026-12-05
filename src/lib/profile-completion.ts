import { isValidE164 } from "@/lib/phone";

export interface ProfileCompletenessCandidate {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}

/**
 * Checks whether a user account has filled in essential profile fields:
 * - A real name (non-empty, and not simply matching the email address)
 * - A valid mobile phone in E.164 format
 *
 * The ID number is not needed here: it is given in Identity & verification,
 * and only to be verified (decision 2026-12-05).
 */
export function isProfileComplete(user: ProfileCompletenessCandidate | null | undefined): boolean {
  if (!user) return false;

  const name = user.name?.trim() ?? "";
  const email = user.email?.trim().toLowerCase() ?? "";
  if (!name || (email && name.toLowerCase() === email)) {
    return false;
  }

  const phone = user.phone?.trim() ?? "";
  if (!phone || !isValidE164(phone)) {
    return false;
  }

  return true;
}
