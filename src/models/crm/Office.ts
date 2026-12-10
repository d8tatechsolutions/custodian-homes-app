import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { APPROVAL_KINDS } from "@/lib/crm/permissions";

/**
 * Developer sales office (CRM, client approval 2026-12-10): meetings and site
 * visits (with pick-up, the site pin, group trips and attendance), the front
 * desk lobby, sales tasks, and approvals only the developer gives.
 */

// ------------------------------------------------------------------ meetings / site visits

const attendeeSchema = new Schema(
  {
    leadId: { type: String, default: "" },
    clientId: { type: String, default: "" },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    phone: { type: String, default: "", trim: true, maxlength: 32 },
    attendance: { type: String, enum: ["expected", "attended", "no_show"], default: "expected" },
  },
  { _id: false },
);

const salesMeetingSchema = new Schema(
  {
    developerId: { type: String, required: true },
    developmentId: { type: String, default: "" },
    kind: { type: String, enum: ["meeting", "site_visit"], required: true },
    title: { type: String, default: "", trim: true, maxlength: 150 },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, default: null },
    /** Office room, boardroom or "On site". */
    place: { type: String, default: "", trim: true, maxlength: 150 },
    /** Site visits: where and when the group is picked up (decision 2026-12-10). */
    pickup: {
      place: { type: String, default: "", trim: true, maxlength: 200 },
      at: { type: Date, default: null },
    },
    /** Several leads on one trip share one site visit. */
    attendees: { type: [attendeeSchema], default: [] },
    hostUserId: { type: String, required: true },
    status: { type: String, enum: ["planned", "done", "cancelled"], default: "planned" },
    outcome: { type: String, default: "", trim: true, maxlength: 2000 },
    nextStep: { type: String, default: "", trim: true, maxlength: 500 },
    /** The follow-up task made for the next morning (once). */
    followUpTaskIds: { type: [String], default: [] },
    createdByUserId: { type: String, required: true },
  },
  { timestamps: true },
);
salesMeetingSchema.index({ developerId: 1, startsAt: 1 });
salesMeetingSchema.index({ developerId: 1, hostUserId: 1, startsAt: 1 });
salesMeetingSchema.index({ "attendees.leadId": 1 });
salesMeetingSchema.index({ "attendees.clientId": 1 });

export const SalesMeeting =
  mongoose.models.SalesMeeting ||
  model<InferSchemaType<typeof salesMeetingSchema>>("SalesMeeting", salesMeetingSchema);

// ------------------------------------------------------------------ lobby

const lobbyVisitSchema = new Schema(
  {
    developerId: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    phone: { type: String, default: "", trim: true, maxlength: 32 },
    purpose: { type: String, default: "", trim: true, maxlength: 300 },
    hostUserId: { type: String, default: "" },
    meetingId: { type: String, default: "" },
    leadId: { type: String, default: "" },
    status: { type: String, enum: ["waiting", "with_staff", "served"], default: "waiting" },
    room: { type: String, default: "", trim: true, maxlength: 100 },
    checkedInAt: { type: Date, required: true },
    seenAt: { type: Date, default: null },
    servedAt: { type: Date, default: null },
    /** checked in by front desk, or by scanning the office QR code. */
    via: { type: String, enum: ["desk", "qr"], default: "desk" },
    checkedInByUserId: { type: String, default: "" },
  },
  { timestamps: true },
);
lobbyVisitSchema.index({ developerId: 1, checkedInAt: -1 });
lobbyVisitSchema.index({ developerId: 1, status: 1 });

export const LobbyVisit =
  mongoose.models.LobbyVisit ||
  model<InferSchemaType<typeof lobbyVisitSchema>>("LobbyVisit", lobbyVisitSchema);

// ------------------------------------------------------------------ sales tasks

const salesTaskSchema = new Schema(
  {
    developerId: { type: String, required: true },
    developmentId: { type: String, default: "" },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    details: { type: String, default: "", trim: true, maxlength: 3000 },
    assigneeUserId: { type: String, required: true },
    dueAt: { type: Date, default: null },
    status: { type: String, enum: ["open", "done", "cancelled"], default: "open" },
    kind: {
      type: String,
      enum: ["general", "follow_up", "call", "document", "payment", "visit_follow_up", "approval"],
      default: "general",
    },
    leadId: { type: String, default: "" },
    clientId: { type: String, default: "" },
    reservationId: { type: String, default: "" },
    /** Prevents a job making the same task twice. */
    dedupeKey: { type: String, default: "" },
    createdByUserId: { type: String, required: true },
    doneAt: { type: Date, default: null },
  },
  { timestamps: true },
);
salesTaskSchema.index({ developerId: 1, assigneeUserId: 1, status: 1, dueAt: 1 });
salesTaskSchema.index(
  { developerId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: "string", $gt: "" } } },
);

export const SalesTask =
  mongoose.models.SalesTask ||
  model<InferSchemaType<typeof salesTaskSchema>>("SalesTask", salesTaskSchema);

// ------------------------------------------------------------------ approvals

const salesApprovalSchema = new Schema(
  {
    developerId: { type: String, required: true },
    developmentId: { type: String, default: "" },
    kind: { type: String, enum: [...APPROVAL_KINDS], required: true },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "withdrawn"],
      default: "pending",
    },
    /** What is asked, for example { percent: 5 } or the new schedule. */
    payload: { type: Schema.Types.Mixed, default: {} },
    reservationId: { type: String, default: "" },
    unitId: { type: String, default: "" },
    clientId: { type: String, default: "" },
    reason: { type: String, default: "", trim: true, maxlength: 1000 },
    requestedByUserId: { type: String, required: true },
    decidedByUserId: { type: String, default: "" },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: "", trim: true, maxlength: 1000 },
    /** The change was carried out after approval (once). */
    appliedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
salesApprovalSchema.index({ developerId: 1, status: 1, createdAt: -1 });
salesApprovalSchema.index({ reservationId: 1, kind: 1, status: 1 });

export const SalesApproval =
  mongoose.models.SalesApproval ||
  model<InferSchemaType<typeof salesApprovalSchema>>("SalesApproval", salesApprovalSchema);
