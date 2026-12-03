import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * pending: sent by the owner, waiting for the manager to accept or decline.
 * active: the manager runs the property (an active `ManagementAssignment`).
 * declined / cancelled: answered by the manager / withdrawn by the owner.
 * ended: the owner ended it; the manager's access and their staff's access end.
 */
export const APPOINTMENT_STATUSES = [
  "pending",
  "active",
  "declined",
  "cancelled",
  "ended",
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Whose M-Pesa account tenants pay into on this property. */
export const RENT_PAYEES = ["owner", "manager"] as const;
export type RentPayee = (typeof RENT_PAYEES)[number];

/**
 * An owner appointing a property manager for one property (client decision
 * 2026-12-03): the agreed fee, where rent is paid, and the access record it
 * opened. One manager per property at a time.
 */
const managerAppointmentSchema = new Schema(
  {
    propertyId: { type: String, required: true },
    ownerId: { type: String, required: true },
    managerUserId: { type: String, required: true },
    status: { type: String, enum: [...APPOINTMENT_STATUSES], default: "pending" },
    /** Management fee as a percentage of the rent collected (0–100). */
    feePercent: { type: Number, required: true, min: 0, max: 100 },
    rentTo: { type: String, enum: [...RENT_PAYEES], default: "owner" },
    /** The `ManagementAssignment` opened when the manager accepted. */
    assignmentId: { type: String, default: "" },
    note: { type: String, default: "", maxlength: 2000 },
    invitedByUserId: { type: String, required: true },
    respondedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    endedByUserId: { type: String, default: "" },
    endReason: { type: String, default: "", maxlength: 500 },
  },
  { timestamps: true },
);

// One manager per property: at most one open or running appointment.
managerAppointmentSchema.index(
  { propertyId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ["pending", "active"] } } },
);
managerAppointmentSchema.index({ managerUserId: 1, status: 1 });
managerAppointmentSchema.index({ ownerId: 1, status: 1 });

export type ManagerAppointmentDocument = InferSchemaType<typeof managerAppointmentSchema>;

export const ManagerAppointment =
  mongoose.models.ManagerAppointment ||
  model<ManagerAppointmentDocument>("ManagerAppointment", managerAppointmentSchema);
