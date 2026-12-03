/**
 * Account roles in one place (client decision 2026-12-03). Pure: safe for
 * client and server code. Internal codes never change; what people see comes
 * from `lib/role-labels`.
 *
 * - `member`: anyone who signs up to look for a home. Books visits, applies,
 *   saves homes and asks about homes for sale. Becomes a tenant when an
 *   application is approved or an owner's invitation is accepted, and goes
 *   back to member when the last lease ends.
 * - `tenant`, `custodian`, `caretaker`: by invitation only.
 */
export const ROLES = [
  "member",
  "tenant",
  "caretaker",
  "custodian",
  "admin",
  "broker",
  "system-admin",
] as const;

export type Role = (typeof ROLES)[number];

/** Roles anyone may choose when creating an account. */
export const SIGNUP_ROLES = ["member", "admin"] as const satisfies readonly Role[];
export type SignupRole = (typeof SIGNUP_ROLES)[number];

/**
 * Kinds of owner account (decision 2026-12-03). Property managers and
 * developers are owner accounts: on their own properties they are the owner;
 * a manager works on other owners' properties only through an appointment.
 */
export const ACCOUNT_TYPES = ["owner", "manager", "developer"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export function isAccountType(value: unknown): value is AccountType {
  return typeof value === "string" && (ACCOUNT_TYPES as readonly string[]).includes(value);
}

/** What people pick at sign-up, and the account it creates. */
export const SIGNUP_CHOICES = ["member", "owner", "manager", "developer"] as const;
export type SignupChoice = (typeof SIGNUP_CHOICES)[number];

export function signupAccount(choice: SignupChoice): {
  role: SignupRole;
  accountType?: AccountType;
} {
  return choice === "member" ? { role: "member" } : { role: "admin", accountType: choice };
}

export function isSignupChoice(value: unknown): value is SignupChoice {
  return typeof value === "string" && (SIGNUP_CHOICES as readonly string[]).includes(value);
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function isSignupRole(value: unknown): value is SignupRole {
  return typeof value === "string" && (SIGNUP_ROLES as readonly string[]).includes(value);
}

/** People looking for a home: may book visits, apply and keep saved homes on the account. */
export const HOME_SEEKER_ROLES = ["member", "tenant"] as const satisfies readonly Role[];

export function isHomeSeeker(role: unknown): role is (typeof HOME_SEEKER_ROLES)[number] {
  return typeof role === "string" && (HOME_SEEKER_ROLES as readonly string[]).includes(role);
}
