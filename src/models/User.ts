import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { SALES_PERMISSIONS } from "@/lib/crm/permissions";
import { ACCOUNT_TYPES, type AccountType, ROLES, type Role } from "@/lib/roles";
import { generateUserCode } from "@/lib/user-code";

export interface IUserSettings {
  emailNotifications: boolean;
  smsNotifications: boolean;
  marketingEmails: boolean;
  moderationReminders: boolean;
  language: string;
  theme: string;
}

export interface IUser {
  email?: string;
  /**
   * Permanent, unique `CXXXXXX` identifier. Optional at the schema level so
   * documents written before the rollout remain valid; generation is enforced
   * by the `pre("validate")` hook and the creation-path retry wrapper.
   */
  userCode?: string;
  name: string;
  passwordHash: string;
  role: Role;
  privileges: string[];
  /** Display title for staff: a caretaker marked "agent" is shown as "Agent". */
  staffTitle?: "" | "agent" | "sales" | "front_desk" | "finance";
  salesPermissions?: string[];
  /** Owner accounts only: an owner, a property manager or a developer. */
  accountType?: AccountType;
  /** ACC-4: when an unconfirmed, empty account was reminded it will be removed. */
  cleanupReminderAt?: Date | null;
  /** ACC-6: two-step sign-in (never selected unless asked for with "+twoFactor"). */
  twoFactor?: {
    enabled?: boolean;
    secretEnc?: string;
    pendingSecretEnc?: string;
    lastStep?: number;
    recoveryHashes?: string[];
    enabledAt?: Date | null;
  } | null;
  /** INV-9: printed on PDF invoices and receipts (owner accounts). */
  invoiceProfile?: {
    businessName?: string;
    address?: string;
    phone?: string;
    email?: string;
    taxPin?: string;
    logoUrl?: string;
  };
  verification?: {
    status: "none" | "pending" | "verified" | "rejected";
    legalName?: string;
    registrationNumber?: string;
    earbNumber?: string;
    documents?: { kind: string; url: string; name?: string; uploadedAt?: Date }[];
    submittedAt?: Date | null;
    reviewedAt?: Date | null;
    reviewedByUserId?: string;
    note?: string;
  };
  isActive: boolean;
  isVerified: boolean;
  /** When the email link was opened (accounts confirmed before 2026-12-05 have none). */
  emailVerifiedAt?: Date | null;
  phone: string;
  whatsapp: string;
  nationalId: string;
  identityCheck?: {
    status: "none" | "started" | "in_review" | "verified" | "failed";
    checkId: string;
    documentType: string;
    last4: string;
    verifiedAt: Date | null;
    /** The ID's country (ISO 3166 alpha-2): the person's country once verified. */
    country?: string;
  };
  /** When the person last changed their own mobile number in Settings. */
  phoneChangedAt?: Date | null;
  /** Devices signed in from (a hash of each device's random cookie), newest last. */
  knownDevices?: { hash: string; seenAt: Date }[];
  verificationToken?: string;
  verificationTokenExpiry?: Date;
  /** SHA-256 of the password-reset link token (separate from email verification). */
  resetPasswordToken?: string;
  resetPasswordTokenExpiry?: Date;
  /** When the person chose their own password (sign-up, reset, change, first set). */
  passwordSetAt?: Date;
  /**
   * Until when an account that never chose a password may set one without the
   * current password: 30 minutes after it opened its own email link.
   */
  passwordSetupUntil?: Date;
  /** Last weekly listings digest sent (so a second run the same week sends none). */
  marketingDigestSentAt?: Date;
  /**
   * Monotonic session version. Bumped whenever the account's role or security
   * posture changes; JWTs carrying an older value are rejected so a role change
   * takes effect without waiting for the 7-day token to expire.
   */
  tokenVersion: number;
  invoiceCounters: Record<string, number>;
  migratedFromOwner?: boolean;
  settings: IUserSettings;
}

const userSettingsSchema = new Schema<IUserSettings>(
  {
    emailNotifications: { type: Boolean, default: true },
    smsNotifications: { type: Boolean, default: true },
    marketingEmails: { type: Boolean, default: false },
    moderationReminders: { type: Boolean, default: true },
    language: { type: String, default: "en" },
    theme: { type: String, default: "system" },
  },
  { _id: false },
);

const userSchema = new Schema<IUser>(
  {
    email: { type: String, required: false, trim: true, lowercase: true },
    userCode: { type: String, trim: true, uppercase: true, required: false },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: [...ROLES],
      required: true,
    },
    privileges: {
      type: [String],
      enum: [
        "create_property",
        "edit_property",
        "delete_assigned_property",
        "manage_units",
        "manage_tenants",
        "process_move_requests",
        "manage_invoices",
        "manage_complaints",
        "manage_tasks",
        "manage_announcements",
        "send_messages",
        "manage_documents",
        "assign_privileges",
      ],
      default: [],
    },
    // Caretakers who manage a property for its owner are shown as "Agent"
    // (same permissions as a caretaker; label only). On a developer's team a
    // caretaker-role account may instead be a Sales agent, Front desk or Finance
    // (CRM, decision 2026-12-10), with switchable sales permissions.
    staffTitle: {
      type: String,
      enum: ["", "agent", "sales", "front_desk", "finance"],
      default: "",
    },
    salesPermissions: { type: [String], enum: [...SALES_PERMISSIONS], default: [] },
    accountType: { type: String, enum: [...ACCOUNT_TYPES], default: "owner" },
    // ACC-4: reminder before an unconfirmed, empty account is removed.
    cleanupReminderAt: { type: Date, default: null },
    // ACC-6: two-step sign-in. The secret is encrypted and never selected by default.
    twoFactor: {
      type: new Schema(
        {
          enabled: { type: Boolean, default: false },
          secretEnc: { type: String, default: "" },
          pendingSecretEnc: { type: String, default: "" },
          lastStep: { type: Number, default: -1 },
          recoveryHashes: { type: [String], default: [] },
          enabledAt: { type: Date, default: null },
        },
        { _id: false },
      ),
      default: null,
      select: false,
    },
    // INV-9: the details printed on PDF invoices and receipts.
    invoiceProfile: {
      businessName: { type: String, default: "", trim: true, maxlength: 120 },
      address: { type: String, default: "", trim: true, maxlength: 300 },
      phone: { type: String, default: "", trim: true, maxlength: 40 },
      email: { type: String, default: "", trim: true, maxlength: 200 },
      taxPin: { type: String, default: "", trim: true, maxlength: 40 },
      logoUrl: { type: String, default: "", trim: true, maxlength: 500 },
    },
    /**
     * Owner accounts (owners, managers, developers) are checked by Custodian
     * Homes before anything they list goes public (decision 2026-12-03).
     */
    verification: {
      status: {
        type: String,
        enum: ["none", "pending", "verified", "rejected"],
        default: "none",
      },
      legalName: { type: String, default: "", trim: true, maxlength: 150 },
      registrationNumber: { type: String, default: "", trim: true, maxlength: 60 },
      earbNumber: { type: String, default: "", trim: true, maxlength: 60 },
      documents: {
        type: [
          {
            kind: {
              type: String,
              enum: [
                "id",
                "title_deed",
                "ownership_proof",
                "business_registration",
                "earb_licence",
                "other",
              ],
              required: true,
            },
            url: { type: String, required: true, maxlength: 500 },
            name: { type: String, default: "", maxlength: 200 },
            uploadedAt: { type: Date, default: Date.now },
            _id: false,
          },
        ],
        default: [],
      },
      submittedAt: { type: Date, default: null },
      reviewedAt: { type: Date, default: null },
      reviewedByUserId: { type: String, default: "" },
      note: { type: String, default: "", maxlength: 500 },
    },
    isActive: { type: Boolean, default: true },
    isVerified: { type: Boolean, default: false },
    emailVerifiedAt: { type: Date, default: null },
    // Mobile number in E.164 form, e.g. "+254712345678" (country code included).
    phone: { type: String, trim: true, default: "" },
    // WhatsApp number in E.164 form. An empty string means "same as phone".
    whatsapp: { type: String, trim: true, default: "" },
    // Government-issued identity number. Stored encrypted at rest (see
    // src/lib/crypto.ts); callers normalise it before encrypting. PII.
    nationalId: { type: String, trim: true, default: "" },
    // Identity check (Didit, decision 2026-12-10): the result only, never the photos.
    identityCheck: {
      status: {
        type: String,
        enum: ["none", "started", "in_review", "verified", "failed"],
        default: "none",
      },
      checkId: { type: String, default: "" },
      documentType: { type: String, default: "" },
      last4: { type: String, default: "" },
      verifiedAt: { type: Date, default: null },
      country: { type: String, default: "", maxlength: 2 },
    },
    phoneChangedAt: { type: Date, default: null },
    knownDevices: {
      type: [new Schema({ hash: String, seenAt: Date }, { _id: false })],
      default: [],
      select: false,
    },
    verificationToken: { type: String },
    verificationTokenExpiry: { type: Date },
    resetPasswordToken: { type: String },
    resetPasswordTokenExpiry: { type: Date },
    passwordSetAt: { type: Date },
    passwordSetupUntil: { type: Date },
    marketingDigestSentAt: { type: Date },
    tokenVersion: { type: Number, default: 0 },
    invoiceCounters: { type: Schema.Types.Map, of: Number, default: {} },
    migratedFromOwner: { type: Boolean, default: false },
    settings: { type: userSettingsSchema, default: () => ({}) },
  },
  {
    timestamps: true,
  },
);

userSchema.index({ role: 1, isActive: 1 });
// Email-link lookups (verify, invite, reset). Sparse: only accounts with a pending link.
userSchema.index({ verificationToken: 1 }, { sparse: true });
userSchema.index({ resetPasswordToken: 1 }, { sparse: true });
userSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $gt: "" } } });
userSchema.index({ email: 1 }, { unique: true, sparse: true });
// The admin's newest-first list.
userSchema.index({ createdAt: -1, _id: -1 });
// Partial (not sparse): the field must be genuinely absent on un-backfilled
// documents, never `""` — see .opencode/plans/user-code.md §9.1.
userSchema.index(
  { userCode: 1 },
  {
    unique: true,
    name: "user_code_unique",
    partialFilterExpression: { userCode: { $gt: "" } },
  },
);

const USER_CODE_IMMUTABLE_MESSAGE = "userCode is immutable once assigned";

/**
 * Backstop for any creation path that does not go through `withUserCodeRetry`.
 * An explicitly supplied candidate always wins, so the retry loop can re-roll.
 */
userSchema.pre("validate", function assignUserCode() {
  // Update validators run with `this` bound to a Query, not a document.
  if (this instanceof mongoose.Query) return;

  const doc = this as mongoose.HydratedDocument<IUser>;
  if (doc.isNew && doc.userCode == null) {
    doc.userCode = generateUserCode();
    return;
  }
  // Loud guard instead of `immutable: true`, which silently writes nothing.
  if (!doc.isNew && doc.isModified("userCode")) {
    throw new Error(USER_CODE_IMMUTABLE_MESSAGE);
  }
});

function isUserCodePath(key: string): boolean {
  return key === "userCode" || key.startsWith("userCode.");
}

function touchesUserCodePath(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  return Object.keys(value as Record<string, unknown>).some(isUserCodePath);
}

function assertUserCodeNotWritten(update: unknown): void {
  if (!update || typeof update !== "object") return;
  const record = update as Record<string, unknown>;
  const operators = Object.keys(record).filter((key) => key.startsWith("$"));

  // Replacement-style update: the whole document is the payload.
  if (operators.length === 0) {
    if (touchesUserCodePath(record)) throw new Error(USER_CODE_IMMUTABLE_MESSAGE);
    return;
  }

  for (const operator of operators) {
    const payload = record[operator];
    if (touchesUserCodePath(payload)) throw new Error(USER_CODE_IMMUTABLE_MESSAGE);
    if (operator === "$rename" && payload && typeof payload === "object") {
      const targets = Object.values(payload as Record<string, unknown>);
      if (targets.some((target) => typeof target === "string" && isUserCodePath(target))) {
        throw new Error(USER_CODE_IMMUTABLE_MESSAGE);
      }
    }
  }
}

// Document hooks do not run for update operations, so the immutability guard
// has to be repeated at the query layer.
userSchema.pre("updateOne", function guardUserCodeUpdateOne() {
  assertUserCodeNotWritten(this.getUpdate());
});
userSchema.pre("updateMany", function guardUserCodeUpdateMany() {
  assertUserCodeNotWritten(this.getUpdate());
});
userSchema.pre("findOneAndUpdate", function guardUserCodeFindOneAndUpdate() {
  assertUserCodeNotWritten(this.getUpdate());
});

export type UserDocument = InferSchemaType<IUser>;

export const User = mongoose.models.User || model<IUser>("User", userSchema);
