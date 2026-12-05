import {
  BadgeCheck,
  Bell,
  Briefcase,
  CreditCard,
  FileCheck2,
  FileText,
  IdCard,
  Languages,
  type LucideIcon,
  MailCheck,
  ShieldCheck,
  Smartphone,
  User,
  Users,
} from "lucide-react";
import { type KycPageKey, kycPagesFor } from "@/lib/kyc";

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
  | "kyc"
  | "app"
  | "invoice";

export interface SettingsSection {
  key: SettingsSectionKey;
  title: string;
  description: string;
  icon: LucideIcon;
  /** A page that lives elsewhere (the broker's business profile). */
  href?: string;
}

const PROFILE: SettingsSection = {
  key: "profile",
  title: "Profile",
  description: "Your name, mobile and WhatsApp.",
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
/**
 * Identity & verification (KYC, decision 2026-12-05): its own sub-pages,
 * listed in `KYC_PAGES` below.
 */
const KYC: SettingsSection = {
  key: "kyc",
  title: "Identity & verification",
  description: "Your ID number, email and mobile checks, and verification.",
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
/** Which sections each account type has, in the order they are listed. */
export const SETTINGS_SECTIONS: Record<SettingsRole, SettingsSection[]> = {
  admin: [PROFILE, KYC, SECURITY, NOTIFICATIONS, LANGUAGE, PAYMENTS, INVOICE, APP],
  custodian: [PROFILE, KYC, SECURITY, NOTIFICATIONS, LANGUAGE, TEAM, APP],
  caretaker: [PROFILE, KYC, SECURITY, NOTIFICATIONS, LANGUAGE, TEAM, APP],
  tenant: [PROFILE, KYC, SECURITY, NOTIFICATIONS, LANGUAGE, APP],
  member: [PROFILE, KYC, SECURITY, NOTIFICATIONS, LANGUAGE, APP],
  broker: [PROFILE, KYC, SECURITY, NOTIFICATIONS, LANGUAGE, APP],
  "system-admin": [PROFILE, KYC, SECURITY, NOTIFICATIONS, LANGUAGE, APP],
};

export interface KycPage {
  key: KycPageKey;
  title: string;
  description: string;
  icon: LucideIcon;
  /** A page that lives elsewhere: the broker's business profile keeps its own page. */
  href?: string;
}

const KYC_PAGES: Record<KycPageKey, KycPage> = {
  id: {
    key: "id",
    title: "ID number",
    description: "Your national ID or passport number, kept private and encrypted.",
    icon: IdCard,
  },
  contact: {
    key: "contact",
    title: "Email and mobile",
    description: "Whether your email address and mobile number are confirmed.",
    icon: MailCheck,
  },
  documents: {
    key: "documents",
    title: "Verification documents",
    description: "Your documents, checked before anything you list goes public.",
    icon: FileCheck2,
  },
  business: {
    key: "business",
    title: "Business profile",
    description: "Agency, licence, payout details and verification.",
    icon: Briefcase,
    href: "/dashboard/broker/profile",
  },
};

/** The KYC sub-pages a role has, in order (`lib/kyc` decides which). */
export function kycPages(role: SettingsRole): KycPage[] {
  return kycPagesFor(role).map((key) => KYC_PAGES[key]);
}

/** The KYC sub-page for a URL segment, or null (the page then 404s). */
export function findKycPage(role: SettingsRole, key: string): KycPage | null {
  return kycPages(role).find((p) => p.key === key && !p.href) ?? null;
}

export function kycHref(role: SettingsRole, page?: KycPage): string {
  if (page?.href) return page.href;
  return `${settingsBase(role)}/kyc${page ? `/${page.key}` : ""}`;
}

/**
 * Old settings addresses that moved (links in emails and notifications already
 * sent still work): Verification is now under Identity & verification.
 */
export function movedSectionHref(role: SettingsRole, key: string): string | null {
  if (key === "verification" && role === "admin") return `${settingsBase(role)}/kyc/documents`;
  return null;
}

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
