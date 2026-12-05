import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { Role } from "@/lib/permissions";
import { isValidE164, isValidMobile, normalizeStoredPhone } from "@/lib/phone";
import { withUserCodeRetry } from "@/lib/user-code";
import { User } from "@/models/User";

export function normalizeContactEmail(value?: string | null): string {
  return (value ?? "").trim().toLowerCase();
}

export function normalizeContactPhone(value?: string | null): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return "";
  const normalized = normalizeStoredPhone(trimmed);
  return isValidE164(normalized) ? normalized : "";
}

/**
 * A number someone is entering now (sign-up, invites, new tenants): normalised,
 * and "" unless it is a real mobile number for its country (decision
 * 2026-12-05). Numbers already stored are read with `normalizeContactPhone`.
 */
export function normalizeNewPhone(value?: string | null): string {
  const phone = normalizeContactPhone(value);
  return phone && isValidMobile(phone) ? phone : "";
}

export type IdentityConflictKind = "missing-contact" | "invalid-phone" | "identity-conflict";

export interface IdentityConflict {
  kind: IdentityConflictKind;
  message: string;
}

export interface ContactIdentity {
  email: string;
  phone: string;
}

export interface ResolvedContactUser {
  _id?: unknown;
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: Role;
  isActive?: boolean;
  isVerified?: boolean;
  privileges?: string[];
}

export interface ResolveContactInput {
  email?: string | null;
  phone?: string | null;
}

export type ResolveContactResult =
  | ({ ok: true; user: ResolvedContactUser | null } & ContactIdentity)
  | ({ ok: false; user?: undefined } & IdentityConflict & ContactIdentity);

export async function resolveUserByContact(
  input: ResolveContactInput,
): Promise<ResolveContactResult> {
  const email = normalizeContactEmail(input.email);
  const rawPhone = (input.phone ?? "").trim();
  const phone = normalizeContactPhone(rawPhone);

  if (!email && !rawPhone) {
    return {
      ok: false,
      email,
      phone,
      kind: "missing-contact",
      message: "Email or phone is required",
    };
  }
  if (rawPhone && !phone) {
    return {
      ok: false,
      email,
      phone,
      kind: "invalid-phone",
      message: "Enter a valid mobile number with its country code",
    };
  }

  const [byEmail, byPhone] = await Promise.all([
    email ? User.findOne({ email }).lean() : Promise.resolve(null),
    phone ? User.findOne({ phone }).lean() : Promise.resolve(null),
  ]);
  // A new number must be a real mobile; an account's number saved before the
  // stricter check (2026-12-05) still finds that account.
  if (phone && !byPhone && !isValidMobile(phone)) {
    return {
      ok: false,
      email,
      phone,
      kind: "invalid-phone",
      message: "Enter a valid mobile number with its country code",
    };
  }

  if (
    byEmail &&
    byPhone &&
    String((byEmail as ResolvedContactUser)._id ?? "") !==
      String((byPhone as ResolvedContactUser)._id ?? "")
  ) {
    return {
      ok: false,
      email,
      phone,
      kind: "identity-conflict",
      message: "Email and phone belong to different accounts",
    };
  }

  return {
    ok: true,
    email,
    phone,
    user: (byEmail ?? byPhone ?? null) as ResolvedContactUser | null,
  };
}

export interface CreatePhoneOnlyAccountInput {
  role: Role;
  name: string;
  phone: string;
  privileges?: string[];
}

export async function createPhoneOnlyAccount(input: CreatePhoneOnlyAccountInput) {
  const phone = normalizeNewPhone(input.phone);
  if (!phone) {
    throw new Error("Enter a valid mobile number with its country code");
  }

  const plainPassword = crypto.randomBytes(12).toString("base64url");
  const passwordHash = await bcrypt.hash(plainPassword, 12);
  const user = await withUserCodeRetry((userCode) =>
    User.create({
      email: undefined,
      name: input.name.trim(),
      phone,
      passwordHash,
      role: input.role,
      isActive: true,
      isVerified: true,
      privileges: input.privileges ?? [],
      userCode,
    }),
  );

  return { user, password: plainPassword };
}
