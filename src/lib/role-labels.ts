/**
 * What users SEE for each role (client decision 2026-11-26). Internal role
 * codes are unchanged — only labels: the `admin` role is shown as "Owner",
 * and a caretaker flagged as a managing agent is shown as "Agent".
 */
export const ROLE_LABELS: Record<string, string> = {
  member: "Member",
  tenant: "Tenant",
  caretaker: "Caretaker",
  custodian: "Custodian",
  admin: "Owner",
  broker: "Broker",
  "system-admin": "Platform admin",
  system: "System",
};

export type StaffTitle = "" | "agent" | "sales" | "front_desk" | "finance";

/** Titles on a developer's team (CRM, decision 2026-12-10). */
const SALES_TITLE_WORDS: Record<string, string> = {
  sales: "Sales agent",
  front_desk: "Front desk",
  finance: "Finance",
};

/** What each kind of owner account is called (decision 2026-12-03). */
export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  owner: "Owner",
  manager: "Property manager",
  developer: "Developer",
};

/**
 * Display name for a role; caretakers marked as managing agents read "Agent",
 * and owner accounts read Owner, Property manager or Developer.
 */
export function roleLabel(
  role: string | null | undefined,
  staffTitle?: StaffTitle | string | null,
  accountType?: string | null,
): string {
  if (role === "caretaker" && staffTitle === "agent") return "Agent";
  if (role === "caretaker" && staffTitle && SALES_TITLE_WORDS[staffTitle]) {
    return SALES_TITLE_WORDS[staffTitle];
  }
  if (role === "admin" && accountType && ACCOUNT_TYPE_LABELS[accountType]) {
    return ACCOUNT_TYPE_LABELS[accountType];
  }
  if (!role) return "";
  return ROLE_LABELS[role] ?? role.charAt(0).toUpperCase() + role.slice(1);
}

/** Plural / generic wording used in sentences ("Only the owner can …"). */
export const OWNER_WORD = "owner";
