/**
 * Developer sales system (CRM, client approval 2026-12-10): who may do what.
 *
 * The developer (role `admin`, accountType `developer`) may do everything in
 * their own projects. Their team gets three new titles on caretaker-role
 * accounts: Sales agent, Front desk and Finance. Each title starts with the
 * permissions below; the developer can switch each one on or off per person.
 * Brokers added to a project act only on their own clients.
 */

export const SALES_TITLES = ["sales", "front_desk", "finance"] as const;
export type SalesTitle = (typeof SALES_TITLES)[number];

export const SALES_TITLE_LABELS: Record<SalesTitle, string> = {
  sales: "Sales agent",
  front_desk: "Front desk",
  finance: "Finance",
};

export function isSalesTitle(value: unknown): value is SalesTitle {
  return typeof value === "string" && (SALES_TITLES as readonly string[]).includes(value);
}

/** Every switchable permission, with the words shown on the Team page. */
export const SALES_PERMISSIONS = [
  "leads_work",
  "leads_all",
  "leads_add",
  "units_hold",
  "bookings_make",
  "documents_manage",
  "meetings_manage",
  "lobby_manage",
  "payments_record",
  "notes_issue",
  "money_view",
  "periods_close",
  "clients_all",
  "campaigns_manage",
  "messages_bulk",
  "tasks_manage",
  "aftercare_manage",
  "reports_view",
] as const;
export type SalesPermission = (typeof SALES_PERMISSIONS)[number];

export const SALES_PERMISSION_LABELS: Record<SalesPermission, { label: string; hint: string }> = {
  leads_work: { label: "Work leads", hint: "Call, update and move their own leads" },
  leads_all: { label: "See all leads", hint: "Every lead in the projects, not only their own" },
  leads_add: { label: "Add leads", hint: "Type in walk-ins and imports" },
  units_hold: { label: "Hold units", hint: "Put a 48-hour hold on a unit for a client" },
  bookings_make: { label: "Make bookings", hint: "Turn a hold into a booking with its deposit" },
  documents_manage: {
    label: "Manage documents",
    hint: "Upload and check client documents, send offer letters",
  },
  meetings_manage: { label: "Meetings and site visits", hint: "Book, run and record them" },
  lobby_manage: { label: "Front desk lobby", hint: "Check visitors in and tell the staff member" },
  payments_record: { label: "Record payments", hint: "Receipts for money the buyer paid" },
  notes_issue: { label: "Credit and debit notes", hint: "Corrections to a buyer's account" },
  money_view: { label: "See money", hint: "Payments, statements, cashflow and arrears" },
  periods_close: { label: "Close periods", hint: "Lock a day or month of receipts" },
  clients_all: { label: "See all clients", hint: "Every client file, not only their own" },
  campaigns_manage: { label: "Campaigns", hint: "Create campaigns and tracked links" },
  messages_bulk: { label: "Bulk messages", hint: "Email and SMS to many leads or buyers" },
  tasks_manage: { label: "Sales tasks", hint: "Create and assign tasks" },
  aftercare_manage: {
    label: "Handover and defects",
    hint: "Snag lists, keys and defects after handover",
  },
  reports_view: { label: "Reports", hint: "Sales, collections, cashflow and team results" },
};

/** What each title starts with (the developer may switch any of them). */
export const TITLE_DEFAULT_PERMISSIONS: Record<SalesTitle, SalesPermission[]> = {
  sales: [
    "leads_work",
    "leads_add",
    "units_hold",
    "bookings_make",
    "documents_manage",
    "meetings_manage",
    "tasks_manage",
  ],
  front_desk: ["leads_add", "meetings_manage", "lobby_manage"],
  finance: [
    "payments_record",
    "notes_issue",
    "money_view",
    "periods_close",
    "clients_all",
    "reports_view",
  ],
};

export function isSalesPermission(value: unknown): value is SalesPermission {
  return typeof value === "string" && (SALES_PERMISSIONS as readonly string[]).includes(value);
}

/** Keeps only known permissions, once each, in catalogue order. */
export function cleanPermissions(values: readonly unknown[]): SalesPermission[] {
  const wanted = new Set(values.filter(isSalesPermission));
  return SALES_PERMISSIONS.filter((p) => wanted.has(p));
}

/** Approvals that only the developer gives (client decisions in the proposal). */
export const APPROVAL_KINDS = [
  "discount",
  "price_change",
  "unit_swap",
  "cancellation",
  "refund",
  "credit_note",
  "commission_payout",
  "schedule_revision",
  "bucket_release",
  "clawback",
  "handover_override",
] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

export const APPROVAL_LABELS: Record<ApprovalKind, string> = {
  discount: "Discount",
  price_change: "Price change",
  unit_swap: "Unit swap",
  cancellation: "Cancellation",
  refund: "Refund",
  credit_note: "Credit note",
  commission_payout: "Commission payout",
  schedule_revision: "Revised payment schedule",
  bucket_release: "Release from allocation",
  clawback: "Commission clawback",
  handover_override: "Keys without snag sign-off",
};
