import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { softDeletePlugin } from "@/lib/mongoose-soft-delete";

export type TenantType = "residential" | "commercial" | "owning";

export interface ITenant {
  name: string;
  email?: string;
  phone?: string;
  propertyId: string;
  ownerId: string;
  type: TenantType;
  status: "active" | "pending" | "rejected";
  userId?: string;
  /** Managed by staff without a platform account (decision 2026-12-02). */
  noAccount?: boolean;
  /** When a tenant without an account was last invited to the platform. */
  invitedAt?: Date | null;
  joinedAt?: Date;
  notes?: string;
  /** OPS-3: anonymised 7 years after the tenant left. */
  anonymisedAt?: Date | null;
  deletedAt?: Date | null;
}

const tenantSchema = new Schema<ITenant>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: false, trim: true, lowercase: true },
    phone: { type: String },
    propertyId: { type: String, required: true },
    ownerId: { type: String, required: true },
    type: {
      type: String,
      enum: ["residential", "commercial", "owning"],
      default: "residential",
      required: true,
    },
    status: {
      type: String,
      enum: ["active", "pending", "rejected"],
      default: "pending",
    },
    userId: { type: String, default: "" },
    // A tenant without an account occupies units under this record's id until
    // they sign up and the record is linked (lib/tenant-account).
    noAccount: { type: Boolean, default: false },
    invitedAt: { type: Date, default: null },
    joinedAt: { type: Date },
    notes: { type: String },
    // OPS-3: anonymised 7 years after the tenant left.
    anonymisedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  },
);

// One live tenant per contact per property. Empty/missing contacts are excluded
// from the partial indexes so phone-only tenants are allowed; soft-deleted rows
// are excluded so a contact can be reused after deletion.
tenantSchema.index(
  { propertyId: 1, email: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null, email: { $gt: "" } } },
);
tenantSchema.index(
  { propertyId: 1, phone: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null, phone: { $gt: "" } } },
);
tenantSchema.index({ userId: 1 });
tenantSchema.index({ ownerId: 1 });
tenantSchema.index({ propertyId: 1, status: 1 });
tenantSchema.index({ ownerId: 1, status: 1 });
// Sign-in finds a person's tenancies by account or by email.
tenantSchema.index({ email: 1 });
tenantSchema.index({ deletedAt: 1, createdAt: -1 });
softDeletePlugin(tenantSchema);

export type TenantDocument = InferSchemaType<ITenant>;

export const TENANT_SAFE_FIELDS =
  "name email phone type propertyId ownerId status noAccount invitedAt joinedAt notes createdAt updatedAt";

export const Tenant = mongoose.models.Tenant || model<ITenant>("Tenant", tenantSchema);
