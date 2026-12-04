import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * pending: sent to a member, waiting for them to accept or decline.
 * accepted: the member took the tenancy; the tenant record is linked to them.
 * declined / cancelled: answered by the member / withdrawn by the owner's side.
 */
export const TENANCY_REQUEST_STATUSES = ["pending", "accepted", "declined", "cancelled"] as const;
export type TenancyRequestStatus = (typeof TENANCY_REQUEST_STATUSES)[number];

/**
 * An owner's invitation to an existing member to become the tenant behind a
 * tenant record (client decision 2026-12-03). Nothing on the member's account
 * changes until they accept; accepting links the record and makes them a tenant.
 */
const tenancyRequestSchema = new Schema(
  {
    tenantId: { type: String, required: true },
    propertyId: { type: String, required: true },
    ownerId: { type: String, required: true },
    memberUserId: { type: String, required: true },
    invitedByUserId: { type: String, required: true },
    status: { type: String, enum: [...TENANCY_REQUEST_STATUSES], default: "pending" },
    respondedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// One open invitation per tenant record.
tenancyRequestSchema.index(
  { tenantId: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } },
);
tenancyRequestSchema.index({ memberUserId: 1, status: 1, createdAt: -1 });

export type TenancyRequestDocument = InferSchemaType<typeof tenancyRequestSchema>;

export const TenancyRequest =
  mongoose.models.TenancyRequest ||
  model<TenancyRequestDocument>("TenancyRequest", tenancyRequestSchema);
