import {
  BadgeCheck,
  Bell,
  Briefcase,
  CreditCard,
  FileText,
  Languages,
  type LucideIcon,
  ShieldCheck,
  Smartphone,
  User,
  Users,
} from "lucide-react";

export type SettingsRole =
  | "admin"
  | "custodian"
  | "caretaker"
  | "tenant"
  | "member"
  | "broker"
  | "system-admin";

export type SettingsSectionKey =
  | "profile"
  | "security"
  | "notifications"
  | "language"
  | "payments"
  | "team"
  | "business"
  | "verification"
  | "app"
  | "invoice";

export interface SettingsSection {
  key: SettingsSectionKey;
  title: string;
  description: string;
  icon: LucideIcon;
  /** A section that lives on its own page elsewhere (the broker's business profile). */
  href?: string;
}

const PROFILE: SettingsSection = {
  key: "profile",
  title: "Profile",
  description: "Your name, mobile, WhatsApp and ID number.",
  icon: User,
};
const SECURITY: SettingsSection = {
  key: "security",
  title: "Sign-in & security",
  description: "Change your password and sign out of other devices.",
  icon: ShieldCheck,
};
const NOTIFICATIONS: SettingsSection = {
  key: "notifications",
  title: "Notifications",
  description: "Choose what reaches you by email and SMS.",
  icon: Bell,
};
const LANGUAGE: SettingsSection = {
  key: "language",
  title: "Language",
  description: "English, Kiswahili or Somali.",
  icon: Languages,
};
const PAYMENTS: SettingsSection = {
  key: "payments",
  title: "Payments",
  description: "How tenants can pay rent: manual, M-Pesa or Paystack.",
  icon: CreditCard,
};
const TEAM: SettingsSection = {
  key: "team",
  title: "Your team",
  description: "Whose team you are on, and leaving it.",
  icon: Users,
};
const VERIFICATION: SettingsSection = {
  key: "verification",
  title: "Verification",
  description: "Your documents, checked before anything you list goes public.",
  icon: BadgeCheck,
};
const INVOICE: SettingsSection = {
  key: "invoice",
  title: "Invoice details",
  description: "Your name, contact details and logo on the invoices and receipts tenants get.",
  icon: FileText,
};
const APP: SettingsSection = {
  key: "app",
  title: "Install the app",
  description: "Open it from your phone’s home screen, like any other app.",
  icon: Smartphone,
};
const BUSINESS: SettingsSection = {
  key: "business",
  title: "Business profile",
  description: "Agency, licence, payout details and verification.",
  icon: Briefcase,
  href: "/dashboard/broker/profile",
};

/** Which sections each account type has, in the order they are listed. */
export const SETTINGS_SECTIONS: Record<SettingsRole, SettingsSection[]> = {
  admin: [PROFILE, SECURITY, NOTIFICATIONS, LANGUAGE, VERIFICATION, PAYMENTS, INVOICE, APP],
  custodian: [PROFILE, SECURITY, NOTIFICATIONS, LANGUAGE, TEAM, APP],
  caretaker: [PROFILE, SECURITY, NOTIFICATIONS, LANGUAGE, TEAM, APP],
  tenant: [PROFILE, SECURITY, NOTIFICATIONS, LANGUAGE, APP],
  member: [PROFILE, SECURITY, NOTIFICATIONS, LANGUAGE, APP],
  broker: [PROFILE, SECURITY, NOTIFICATIONS, LANGUAGE, BUSINESS, APP],
  "system-admin": [PROFILE, SECURITY, NOTIFICATIONS, LANGUAGE, APP],
};

export const ROLE_DISPLAY: Record<SettingsRole, string> = {
  admin: "Owner",
  custodian: "Custodian",
  caretaker: "Caretaker",
  tenant: "Tenant",
  member: "Member",
  broker: "Broker",
  "system-admin": "System Administrator",
};

export function settingsBase(role: SettingsRole): string {
  return `/dashboard/${role}/settings`;
}

export function sectionHref(role: SettingsRole, section: SettingsSection): string {
  return section.href ?? `${settingsBase(role)}/${section.key}`;
}

/** The section for a URL segment, or null (the page then 404s). */
export function findSection(role: SettingsRole, key: string): SettingsSection | null {
  return SETTINGS_SECTIONS[role].find((s) => s.key === key && !s.href) ?? null;
}
