import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

/**
 * Developer sales system (CRM, client approval 2026-12-10): client files,
 * leads and marketing campaigns. Everything belongs to one developer
 * (`developerId`) and is only read through `lib/crm/actor` scoping.
 */

// ------------------------------------------------------------------ clients

const personSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 150 },
    phone: { type: String, default: "", trim: true, maxlength: 32 },
    email: { type: String, default: "", trim: true, lowercase: true, maxlength: 254 },
    relation: { type: String, default: "", trim: true, maxlength: 60 },
  },
  { _id: false },
);

/** One buyer (person or company) with everything about their purchases. */
const salesClientSchema = new Schema(
  {
    developerId: { type: String, required: true },
    kind: { type: String, enum: ["person", "company"], default: "person" },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    /** E.164, the first is the main number; duplicates are found by phone. */
    phones: { type: [String], default: [] },
    email: { type: String, default: "", trim: true, lowercase: true, maxlength: 254 },
    /** KRA PIN for Kenyan buyers (shown on documents). */
    taxPin: { type: String, default: "", trim: true, uppercase: true, maxlength: 20 },
    companyRegNo: { type: String, default: "", trim: true, maxlength: 40 },
    address: { type: String, default: "", trim: true, maxlength: 300 },
    country: { type: String, default: "", trim: true, maxlength: 2 },
    coBuyers: { type: [personSchema], default: [] },
    nextOfKin: { type: personSchema, default: null },
    /** The member account, once the buyer has one (buyer page). */
    userId: { type: String, default: "" },
    /** The staff member who looks after the client. */
    ownerUserId: { type: String, default: "" },
    /** The broker who brought the client (credit, decision: one broker per unit). */
    brokerUserId: { type: String, default: "" },
    /** Who registered the client first, and until when they keep the credit. */
    registeredByUserId: { type: String, default: "" },
    creditUntil: { type: Date, default: null },
    tags: { type: [String], default: [] },
    notes: { type: String, default: "", trim: true, maxlength: 5000 },
    /** Given to the buyer (offer letter, statement) to link their member account. */
    claimCode: { type: String, default: "" },
    /** Marketing consent (Data Protection Act): opt-in recorded with the date. */
    marketingConsent: { type: Boolean, default: false },
    marketingConsentAt: { type: Date, default: null },
    /** Identity check result (Didit), never the photos. */
    identity: {
      status: {
        type: String,
        enum: ["none", "pending", "verified", "failed"],
        default: "none",
      },
      checkId: { type: String, default: "" },
      documentType: { type: String, default: "" },
      last4: { type: String, default: "" },
      verifiedAt: { type: Date, default: null },
    },
  },
  { timestamps: true },
);
salesClientSchema.index({ developerId: 1, phones: 1 });
salesClientSchema.index({ developerId: 1, ownerUserId: 1 });
salesClientSchema.index({ developerId: 1, brokerUserId: 1 });
salesClientSchema.index({ userId: 1 });
salesClientSchema.index({ developerId: 1, name: 1 });

export const SalesClient =
  mongoose.models.SalesClient ||
  model<InferSchemaType<typeof salesClientSchema>>("SalesClient", salesClientSchema);

// ------------------------------------------------------------------ leads

export const LEAD_STAGES = [
  "new",
  "contacted",
  "site_visit",
  "negotiating",
  "held",
  "booked",
  "won",
  "lost",
] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const LEAD_SOURCES = [
  "marketplace",
  "project_link",
  "broker_link",
  "office_qr",
  "walk_in",
  "import",
  "phone",
  "referral",
  "other",
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

const salesLeadSchema = new Schema(
  {
    developerId: { type: String, required: true },
    developmentId: { type: String, required: true },
    clientId: { type: String, default: "" },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    /** E.164; the duplicate check is per developer and phone. */
    phone: { type: String, required: true, trim: true, maxlength: 32 },
    email: { type: String, default: "", trim: true, lowercase: true, maxlength: 254 },
    source: { type: String, enum: [...LEAD_SOURCES], default: "other" },
    campaignId: { type: String, default: "" },
    stage: { type: String, enum: [...LEAD_STAGES], default: "new" },
    /** True until the lead is won or lost (the unique index below reads it). */
    open: { type: Boolean, default: true },
    lostReason: { type: String, default: "", trim: true, maxlength: 300 },
    tags: { type: [String], default: [] },
    /** Sales staff the lead is shared out to. */
    assignedToUserId: { type: String, default: "" },
    /** A broker's own lead (only that broker and the developer see it). */
    brokerUserId: { type: String, default: "" },
    registeredByUserId: { type: String, default: "" },
    creditUntil: { type: Date, default: null },
    interest: {
      unitType: { type: String, default: "", trim: true, maxlength: 80 },
      budget: { type: Number, min: 0, default: 0 },
      unitId: { type: String, default: "" },
    },
    /** Facts the automatic score reads (decision: automatic + agent override). */
    facts: {
      siteVisitAttended: { type: Boolean, default: false },
      budgetConfirmed: { type: Boolean, default: false },
      depositReady: { type: Boolean, default: false },
    },
    scoreOverride: { type: String, enum: ["", "hot", "warm", "cold"], default: "" },
    lastContactAt: { type: Date, default: null },
    nextFollowUpAt: { type: Date, default: null },
    /** The uncontacted-lead alert went out (sent once). */
    alertedAt: { type: Date, default: null },
    marketingConsent: { type: Boolean, default: false },
    notes: {
      type: [
        {
          text: { type: String, required: true, trim: true, maxlength: 2000 },
          byUserId: { type: String, required: true },
          at: { type: Date, required: true },
          kind: {
            type: String,
            enum: ["note", "call", "sms", "email", "whatsapp", "meeting", "system"],
            default: "note",
          },
          _id: false,
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);
salesLeadSchema.index({ developerId: 1, phone: 1 });
salesLeadSchema.index({ developerId: 1, developmentId: 1, stage: 1 });
salesLeadSchema.index({ developerId: 1, assignedToUserId: 1, stage: 1 });
salesLeadSchema.index({ developerId: 1, brokerUserId: 1 });
salesLeadSchema.index({ stage: 1, lastContactAt: 1, alertedAt: 1, createdAt: 1 });
salesLeadSchema.index({ developerId: 1, campaignId: 1 });
// One open lead per project and phone: the duplicate check also holds in the database.
salesLeadSchema.index(
  { developmentId: 1, phone: 1 },
  { unique: true, partialFilterExpression: { open: true } },
);

export const SalesLead =
  mongoose.models.SalesLead ||
  model<InferSchemaType<typeof salesLeadSchema>>("SalesLead", salesLeadSchema);

// ------------------------------------------------------------------ campaigns

export const CAMPAIGN_CHANNELS = [
  "facebook",
  "instagram",
  "tiktok",
  "google",
  "whatsapp",
  "sms",
  "email",
  "radio",
  "tv",
  "print",
  "billboard",
  "event",
  "other",
] as const;

const campaignSchema = new Schema(
  {
    developerId: { type: String, required: true },
    developmentId: { type: String, default: "" },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    channel: { type: String, enum: [...CAMPAIGN_CHANNELS], default: "other" },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    budget: { type: Number, min: 0, default: 0 },
    spent: { type: Number, min: 0, default: 0 },
    /** The tracked link: /p/<code> opens the project and tags new leads. */
    code: { type: String, required: true, trim: true, maxlength: 24 },
    status: { type: String, enum: ["active", "ended"], default: "active" },
  },
  { timestamps: true },
);
campaignSchema.index({ code: 1 }, { unique: true });
campaignSchema.index({ developerId: 1, status: 1 });

export const SalesCampaign =
  mongoose.models.SalesCampaign ||
  model<InferSchemaType<typeof campaignSchema>>("SalesCampaign", campaignSchema);
