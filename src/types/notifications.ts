export type NotificationType =
  | "invoice:paid"
  | "invoice:overdue"
  | "lease:expiring"
  | "complaint:created"
  | "complaint:status-changed"
  | "chat:reply"
  | "chat:request"
  | "chat:request-decided"
  | "announcement"
  | "move-request:created"
  | "move-request:decided"
  | "unit:available"
  | "task:assigned"
  | "task:reminder"
  | "task:cost-approval"
  | "task:cost-decided"
  | "task:update"
  | "broker:bid"
  | "broker:listing"
  | "listing:flagged"
  | "sale:listing"
  | "property:listing"
  | "sale:enquiry"
  | "sale:broker"
  | "sale:commission"
  | "team:request"
  | "team:request-decided"
  | "team:membership-ended"
  | "tenancy:request"
  | "tenancy:request-decided"
  | "manager:appointment"
  | "manager:appointment-decided"
  | "manager:appointment-ended"
  | "manager:remittance"
  | "manager:statement"
  | "account:verification"
  | "invoice:payment-review"
  | "invoice:late-fee"
  | "invoice:reminder"
  | "invoice:overdue-summary"
  | "invoice:issued"
  | "invoice:receipt"
  | "invoice:charge-dispute"
  | "broker:commission"
  | "account:cleanup"
  | "application:moving-in"
  | "application:decided"
  | "deposit:deductions"
  | "lease:rent-change"
  | "lease:renewal"
  | "development:reservation"
  | "development:update"
  | "development:broker"
  | "development:handover"
  | "development:instalment"
  | "crm:approval"
  | "crm:lead"
  | "crm:hold"
  | "crm:booking"
  | "crm:meeting"
  | "crm:lobby"
  | "crm:task"
  | "crm:payment"
  | "crm:commission"
  | "crm:document"
  | "crm:handover"
  | "crm:defect"
  | "identity:check"
  | "security:alert"
  | "property:claim-decided"
  | "property:claim-submitted"
  | "visit:booked"
  | "visit:cancelled"
  | "visit:reminder"
  | "visit:reserved"
  | "visit:outcome";

export type NotificationChannel = "in-app" | "email";

/**
 * Serialized notification as returned by `/api/v1/notifications`.
 * `readAt`/`emailSentAt` arrive as ISO strings (or null); dates are ISO via JSON.
 */
export interface AppNotification {
  _id: string;
  recipientUserId: string;
  recipientRole?: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  link: string;
  channels: NotificationChannel[];
  readAt: string | null;
  emailSentAt: string | null;
  createdAt: string;
  updatedAt: string;
}
