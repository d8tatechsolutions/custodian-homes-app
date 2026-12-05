import { roleLabel } from "@/lib/role-labels";

/**
 * Who sees which audit entries, and how much of each (decided 2026-11-28,
 * need-to-know):
 * - system admin: every entry, in full, and can add notes;
 * - owner: entries on properties they own or are assigned to, plus their own
 *   actions, in full;
 * - custodian / caretaker: entries on properties they're actively assigned
 *   to, plus their own actions, with personal contact details hidden;
 * - tenant: their own actions and changes to their own invoices and leases;
 * - broker: their own actions only.
 * Tenants and brokers see who acted by role, not by name.
 */
export type AuditViewerRole =
  | "system-admin"
  | "admin"
  | "custodian"
  | "caretaker"
  | "tenant"
  | "member"
  | "broker";

export type AuditDetail = "full" | "staff" | "self";

export interface AuditViewer {
  role: AuditViewerRole;
  userId: string;
  /** Owner/staff: properties in scope. */
  propertyIds: string[];
  /** Tenant: their own invoice and lease ids. */
  invoiceIds: string[];
  leaseIds: string[];
}

export function auditDetailFor(role: AuditViewerRole): AuditDetail {
  if (role === "system-admin" || role === "admin") return "full";
  if (role === "custodian" || role === "caretaker") return "staff";
  return "self";
}

/** History filter groups → the entity types recorded for them. */
export const AUDIT_TYPE_GROUPS: Record<string, string[]> = {
  invoice: ["invoice", "invoice-run"],
  lease: ["lease"],
  tenant: ["tenant"],
  user: ["user"],
  assignment: ["ManagementAssignment"],
  listing: ["listing", "listing_publisher", "broker_listing", "sale_listing"],
  property: ["Property"],
  commission: [
    "commission_accrual",
    "commission_agreement",
    "commission_payout",
    "attribution",
    "sale_commission",
  ],
  broker: ["broker_profile", "broker_authorization"],
};

/** The Mongo filter that limits entries to what this viewer may see. */
export function auditVisibilityFilter(viewer: AuditViewer): Record<string, unknown> {
  if (viewer.role === "system-admin") return {};
  const own = { actorUserId: viewer.userId };
  if (viewer.role === "admin" || viewer.role === "custodian" || viewer.role === "caretaker") {
    return { $or: [own, { "scope.propertyId": { $in: viewer.propertyIds } }] };
  }
  // A member who used to rent keeps seeing their own invoices and leases.
  if (viewer.role === "tenant" || viewer.role === "member") {
    return {
      $or: [
        own,
        { entityType: "user", entityId: viewer.userId },
        { entityType: "invoice", entityId: { $in: viewer.invoiceIds } },
        { entityType: "lease", entityId: { $in: viewer.leaseIds } },
      ],
    };
  }
  return { $or: [own, { entityType: "user", entityId: viewer.userId }] };
}

/** Personal details hidden from anyone who doesn't see entries in full. */
const PERSONAL_KEY =
  /^(email|phone|phoneNumber|mobile|alternatePhone|nationalId|idNumber|kraPin|dateOfBirth|address|emergencyContact|nextOfKin|passwordHash|ipHash|userAgentHash)$/i;
/** Never shown to anyone (internal or secret material). */
const INTERNAL_KEY =
  /(password|token|secret|hash|cookie|authorization|apikey|api_key|__v|ipHash|userAgentHash)/i;

const MAX_VALUE_LENGTH = 300;

export interface AuditChange {
  field: string;
  before: string;
  after: string;
}

function display(value: unknown, depth = 0): string {
  if (value === null || value === undefined || value === "") return "—";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value.slice(0, MAX_VALUE_LENGTH);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (depth > 2) return "…";
  try {
    return JSON.stringify(value).slice(0, MAX_VALUE_LENGTH);
  } catch {
    return "…";
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Field-by-field differences between the recorded before and after. */
export function auditChanges(before: unknown, after: unknown, detail: AuditDetail): AuditChange[] {
  const b = asRecord(before);
  const a = asRecord(after);
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  const changes: AuditChange[] = [];
  for (const field of keys) {
    if (INTERNAL_KEY.test(field)) continue;
    const beforeText = display(b[field]);
    const afterText = display(a[field]);
    if (beforeText === afterText && Object.keys(b).length > 0) continue;
    const hide = detail !== "full" && PERSONAL_KEY.test(field);
    changes.push({
      field,
      before: hide ? "hidden" : beforeText,
      after: hide ? "hidden" : afterText,
    });
  }
  return changes.slice(0, 40);
}

const ACTION_LABELS: Record<string, string> = {
  "invoice.created": "Invoice created",
  "invoice.generated": "Monthly invoices generated",
  "invoice.issued": "Invoice issued",
  "invoice.updated": "Invoice edited",
  "invoice.voided": "Invoice voided",
  "invoice.deleted": "Draft invoice deleted",
  "invoice.payment_recorded": "Payment recorded by hand",
  "invoice.paid_online": "Online payment received",
  "invoice.online_payment_mismatch": "Online payment of the wrong amount (not applied)",
  "invoice.late_fee_waived": "Late fee waived",
  "invoice.charge_dispute_decided": "Charge dispute answered",
  "commission.mark_paid": "Commission marked paid",
  "commission.confirm": "Commission receipt confirmed",
  "commission.dispute": "Commission payment disputed",
  "commission.restore": "Commission restored",
  "water.reading_recorded": "Water reading recorded",
  "lease.created": "Lease started",
  "lease.updated": "Lease changed",
  "lease.ended": "Lease ended",
  "lease.rent_change_scheduled": "Rent change set",
  "lease.rent_change_cancelled": "Rent change cancelled",
  "lease.term_set": "Lease term set or renewed",
  "lease.frequency_set": "How rent is billed changed",
  "lease.deleted": "Lease deleted",
  "tenant.created": "Tenant added",
  "tenant.updated": "Tenant updated",
  "tenant.deleted": "Tenant removed",
  "user.created": "Account created",
  "user.invited": "Person invited",
  "user.role_changed": "Role changed",
  "user.status_changed": "Account activated or deactivated",
  "user.id_number_changed": "ID number changed",
  "user.id_number_removed": "ID number removed",
  "assignment.grant": "Access granted",
  "assignment.accept": "Access accepted",
  "assignment.revoke": "Access removed",
  "property.structure.update": "Property layout changed",
  "listing.updated": "Listing edited",
  "listing.deleted": "Listing deleted",
  "listing.state_transition": "Listing status changed",
  "caretaker.privileges.updated": "Caretaker permissions changed",
  "caretaker.title_changed": "Caretaker title changed",
  "custodian.updated": "Custodian updated",
  "custodian.revoked": "Custodian removed",
  "commission.accrued": "Commission earned",
  "commission.approved": "Commission approved",
  "commission.reversed": "Commission reversed",
  "commission.clawback_created": "Commission clawed back",
  "commission.payout_created": "Commission payout created",
  "commission.payout_executed": "Commission paid out",
  "commission.payout_failed": "Commission payout failed",
  "audit.note_added": "Note added to history",
  "caretaker.created": "Caretaker account created",
  "caretaker.invited": "Caretaker invited",
  "caretaker.team-requested": "Team request sent to a caretaker",
  "custodian.created": "Custodian account created",
  "custodian.invited": "Custodian invited",
  "custodian.team-requested": "Team request sent to a custodian",
  "team.request-accepted": "Team request accepted",
  "team.request-declined": "Team request declined",
  "team.request-cancelled": "Team request cancelled",
  "team.left": "Left the team",
  "team.member-removed": "Removed from the team",
  "property.claim-approved": "Property claim approved",
  "property.claim-rejected": "Property claim not approved",
  "broker.profile_created": "Broker registered",
  "broker.profile_updated": "Broker profile updated",
  "broker.profile_verified": "Broker verified",
  "broker.profile_rejected": "Broker not verified",
  "broker.profile_suspended": "Broker suspended",
  "broker.authorization_granted": "Broker authorized",
  "broker.authorization_revoked": "Broker authorization revoked",
  "broker.agreement_created": "Commission agreement created",
  "broker.agreement_accepted": "Commission agreement accepted by the broker",
  "broker.agreement_terminated": "Commission agreement ended",
  "broker.publisher_created": "Broker share link created",
  "attribution.locked": "Credit locked in for a tenancy",
  "attribution.confirmed": "Credit confirmed for a tenancy",
  "attribution.confirmed_direct": "Tenancy confirmed as direct",
  "attribution.dispute_resolved": "Credit corrected after a dispute",
  "user.code_lookup": "Account looked up by user code",
  "user.role_cutover": "Role changed (migration)",
  "user.role_rollback": "Role change rolled back",
  "sale_listing.created": "Home for sale created",
  "sale_listing.edited": "Home for sale edited",
  "sale_listing.deleted": "Draft home for sale deleted",
  "sale_listing.withdrawn": "Home taken off the market",
  "sale_listing.submitted": "Home for sale sent for review",
  "sale_listing.auto_approved": "Home for sale passed the automatic check",
  "sale_listing.flagged": "Automatic check sent the home for sale to a person",
  "sale_listing.taken_down": "Home for sale taken down",
  "broker_listing.auto_approved": "Broker listing passed the automatic check",
  "broker_listing.flagged": "Automatic check sent the broker listing to a person",
  "broker_listing.approved": "Broker listing approved",
  "broker_listing.rejected": "Broker listing not approved",
  "broker_listing.taken_down": "Broker listing taken down",
  "property.check_passed": "Passed the automatic check for Find a Home",
  "property.check_flagged": "Automatic check sent the property to a person",
  "property.listing_approved": "Approved for Find a Home",
  "property.listing_rejected": "Not published on Find a Home",
  "property.taken_down": "Taken off Find a Home",
  "sale_listing.approved": "Home for sale approved",
  "sale_listing.rejected": "Home for sale not approved",
  "sale_listing.renewed": "Home for sale renewed",
  "sale_listing.sold": "Home marked sold",
  "sale_listing.broker_appointed": "Broker chosen to sell the home",
  "sale_listing.broker_ended": "Broker's role ended",
  "sale_request.placed": "Broker asked to sell the home",
  "sale_commission.created": "Sale commission recorded",
  "sale_commission.mark_paid": "Sale commission marked paid",
  "sale_commission.confirm": "Sale commission payment confirmed",
  "sale_commission.dispute": "Sale commission disputed",
  "sale_commission.resolve": "Sale commission dispute settled",
};

export function auditActionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  const words = action.replace(/[._:-]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Change";
}

export interface AuditEntryRow {
  _id: unknown;
  actorUserId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string;
  scope?: { propertyId?: string; blockId?: string; unitId?: string };
  before?: unknown;
  after?: unknown;
  createdAt?: Date | string;
}

export interface AuditNoteView {
  id: string;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface AuditEntryView {
  id: string;
  at: string;
  action: string;
  label: string;
  entityType: string;
  entityId: string;
  actor: { name: string; role: string; isYou: boolean };
  propertyId: string;
  propertyTitle: string;
  changes: AuditChange[];
  notes: AuditNoteView[];
}

export function toAuditEntryView(
  row: AuditEntryRow,
  viewer: AuditViewer,
  lookups: {
    names: Map<string, string>;
    propertyTitles: Map<string, string>;
    notes: Map<string, AuditNoteView[]>;
  },
): AuditEntryView {
  const detail = auditDetailFor(viewer.role);
  const id = String(row._id);
  const isYou = row.actorUserId === viewer.userId;
  const role = roleLabel(row.actorRole) || "System";
  const name =
    row.actorUserId === "system"
      ? "System"
      : isYou
        ? "You"
        : detail === "self"
          ? role
          : lookups.names.get(row.actorUserId) || role;
  const propertyId = row.scope?.propertyId ?? "";
  return {
    id,
    at: row.createdAt ? new Date(row.createdAt).toISOString() : "",
    action: row.action,
    label: auditActionLabel(row.action),
    entityType: row.entityType,
    entityId: detail === "self" ? "" : (row.entityId ?? ""),
    actor: { name, role, isYou },
    propertyId: detail === "self" ? "" : propertyId,
    propertyTitle: lookups.propertyTitles.get(propertyId) ?? "",
    changes: auditChanges(row.before, row.after, detail),
    notes: lookups.notes.get(id) ?? [],
  };
}
