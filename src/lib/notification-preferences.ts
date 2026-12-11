import type { NotificationType } from "@/models/Notification";

/**
 * What each Settings → Notifications switch controls (decision 2026-12-01).
 * In-app notifications always arrive; the switches only control email and SMS.
 *
 * - Email notifications: every email.
 * - The role's own alerts switch (`moderationReminders`): the emails for the
 *   events listed below for that role. Off = those stay in-app only.
 * - SMS: urgent events only, when Africa's Talking is set up.
 * - Marketing emails: the weekly new-listings digest (`lib/marketing-digest`).
 */
export const ROLE_ALERT_TYPES: Readonly<Record<string, readonly NotificationType[]>> = {
  // Owner: "Portfolio alerts" — rent, leases, tasks and move requests.
  admin: [
    "invoice:paid",
    "invoice:overdue",
    "lease:expiring",
    "task:update",
    "task:cost-approval",
    "move-request:created",
  ],
  // Custodian: "Complaint updates".
  custodian: ["complaint:created", "complaint:status-changed", "task:update"],
  // Caretaker: "Tenant requests".
  caretaker: ["move-request:created", "complaint:created", "chat:request"],
  // Tenant: "Complaint updates" — progress on what they reported.
  tenant: ["complaint:status-changed", "task:update"],
};

/** The role switch's label and what it says it does, shown in Settings. */
export const ROLE_ALERT_COPY: Readonly<Record<string, { label: string; description: string }>> = {
  admin: {
    label: "Portfolio alerts",
    description: "Email me about rent paid or overdue, leases ending, tasks and move requests.",
  },
  custodian: {
    label: "Complaint updates",
    description: "Email me when a complaint is logged or its status changes.",
  },
  caretaker: {
    label: "Tenant requests",
    description: "Email me when a tenant logs a move request, complaint or chat request.",
  },
  tenant: {
    label: "Complaint updates",
    description: "Email me when something I reported moves forward.",
  },
};

/** Urgent events that also go out by SMS (decision 2026-12-01). */
export const SMS_TYPES: ReadonlySet<NotificationType> = new Set<NotificationType>([
  "invoice:paid",
  "invoice:overdue",
  "task:assigned",
  "move-request:decided",
]);

export interface RecipientPreferences {
  role?: string;
  settings?: {
    emailNotifications?: boolean;
    smsNotifications?: boolean;
    moderationReminders?: boolean;
  } | null;
}

/** Missing settings (older accounts) count as on, as they always have. */
export function wantsEmail(
  recipient: RecipientPreferences | null,
  type: NotificationType,
): boolean {
  // Account alerts always arrive: they are how a person learns it was not them.
  if (type === "security:alert") return true;
  const s = recipient?.settings ?? {};
  if (s.emailNotifications === false) return false;
  const roleTypes = ROLE_ALERT_TYPES[recipient?.role ?? ""] ?? [];
  if (roleTypes.includes(type) && s.moderationReminders === false) return false;
  return true;
}

export function wantsSms(recipient: RecipientPreferences | null, type: NotificationType): boolean {
  if (!SMS_TYPES.has(type)) return false;
  return recipient?.settings?.smsNotifications !== false;
}
