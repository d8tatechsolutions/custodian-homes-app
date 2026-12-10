import mongoose, { type InferSchemaType, model, Schema } from "mongoose";
import { DEFAULT_HOME_COUNTRY, HOME_COUNTRY_CODES } from "@/lib/home-countries";

/**
 * Developers (client decision 2026-12-03). A development is one of the
 * developer's own properties (its blocks are the phases, its units the homes
 * for sale) with a price list, the booking deposit, the instalment plan that
 * buyers get, and the expected completion date.
 *
 * draft: being set up, private. selling: on the Marketplace as a New development.
 * completed: built; still selling what is left. handed_over: the building passed
 * to an owner account; nothing more is sold here.
 */
export const DEVELOPMENT_STATUSES = ["draft", "selling", "completed", "handed_over"] as const;
export type DevelopmentStatus = (typeof DEVELOPMENT_STATUSES)[number];

/**
 * Per-project sales rules (CRM). Each default is a client decision of
 * 2026-12-10; the developer may change them per project.
 */
const salesSettingsSchema = new Schema(
  {
    /** A hold frees the unit after this many hours (checked by time, no job needed). */
    holdHours: { type: Number, min: 1, max: 720, default: 48 },
    /** Days after the booking deposit to sign the agreement and pay the next tranche. */
    agreementDays: { type: Number, min: 1, max: 365, default: 30 },
    /** What happens to the deposit when a booking is cancelled. */
    cancellation: {
      deposit: { type: String, enum: ["refund", "forfeit", "fee"], default: "refund" },
      feePercent: { type: Number, min: 0, max: 100, default: 0 },
    },
    /** Days a staff member or broker keeps credit for a buyer they registered. */
    leadCreditDays: { type: Number, min: 1, max: 730, default: 90 },
    /** Hours before an uncontacted lead raises an alert. */
    leadAlertHours: { type: Number, min: 1, max: 720, default: 24 },
    /** When commission is earned: shares of the commission, in order. */
    commissionSteps: {
      type: [
        {
          trigger: { type: String, enum: ["booking", "paid_percent", "sold"], required: true },
          /** For paid_percent: the share of the price the buyer has paid. */
          paidPercent: { type: Number, min: 0, max: 100, default: 0 },
          /** Share of the commission earned at this step (all steps add up to 100). */
          share: { type: Number, min: 0, max: 100, required: true },
          _id: false,
        },
      ],
      default: () => [
        { trigger: "booking", paidPercent: 0, share: 50 },
        { trigger: "paid_percent", paidPercent: 50, share: 50 },
      ],
    },
    /** In-house staff commission rate on the price (brokers keep their own rate). */
    staffCommissionPercent: { type: Number, min: 0, max: 100, default: 0 },
    /** Late penalties: off unless the developer switches them on. */
    latePenalty: {
      enabled: { type: Boolean, default: false },
      percent: { type: Number, min: 0, max: 100, default: 0 },
      graceDays: { type: Number, min: 0, max: 90, default: 0 },
    },
    /** Brokers on this project may place holds. */
    brokersMayHold: { type: Boolean, default: true },
    /** Defects Liability Period after handover, and fix times. */
    defectsMonths: { type: Number, min: 0, max: 60, default: 6 },
    urgentFixHours: { type: Number, min: 1, max: 720, default: 48 },
    normalFixDays: { type: Number, min: 1, max: 365, default: 14 },
  },
  { _id: false },
);

const developmentSchema = new Schema(
  {
    developerId: { type: String, required: true },
    propertyId: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, default: "", trim: true, maxlength: 5000 },
    location: { type: String, default: "", trim: true, maxlength: 200 },
    photos: { type: [String], default: [] },
    expectedCompletion: { type: Date, default: null },
    status: { type: String, enum: [...DEVELOPMENT_STATUSES], default: "draft" },
    /** Booking deposit: a fixed amount in KES, or a percentage of the price. */
    deposit: {
      kind: { type: String, enum: ["fixed", "percent"], default: "percent" },
      value: { type: Number, min: 0, default: 10 },
    },
    /** The instalment plan a buyer gets for the rest of the price. */
    plan: {
      instalments: { type: Number, min: 1, max: 120, default: 12 },
      everyMonths: { type: Number, min: 1, max: 12, default: 1 },
    },
    /** Reasons the last publish attempt was refused (name and text rules). */
    checkReasons: { type: [{ code: String, field: String, _id: false }], default: [] },
    publishedAt: { type: Date, default: null },
    handedOverTo: { type: String, default: "" },
    handedOverAt: { type: Date, default: null },
    // ---- Developer sales system (CRM, client approval 2026-12-10) ----
    /** Groups the developer's projects, for example Nairobi or Mombasa. */
    zone: { type: String, default: "", trim: true, maxlength: 80 },
    /** Any country of the phone list (`lib/home-countries`). */
    country: { type: String, enum: [...HOME_COUNTRY_CODES], default: DEFAULT_HOME_COUNTRY },
    /** The site's map pin, sent to buyers with site visits. */
    sitePin: {
      latitude: { type: Number, min: -90, max: 90, default: null },
      longitude: { type: Number, min: -180, max: 180, default: null },
      directions: { type: String, default: "", trim: true, maxlength: 500 },
    },
    /** Sales rules for this project; defaults are the client's decisions. */
    sales: { type: salesSettingsSchema, default: () => ({}) },
    /** Shown to the project's buyers once it is complete (no billing here). */
    serviceCharge: {
      monthlyAmount: { type: Number, min: 0, default: 0 },
      covers: { type: String, default: "", trim: true, maxlength: 2000 },
      managedBy: { type: String, default: "", trim: true, maxlength: 150 },
      contactPhone: { type: String, default: "", trim: true, maxlength: 32 },
      contactEmail: { type: String, default: "", trim: true, maxlength: 254 },
      documents: {
        type: [
          {
            name: { type: String, required: true, trim: true, maxlength: 150 },
            fileKey: { type: String, required: true, maxlength: 300 },
            _id: false,
          },
        ],
        default: [],
      },
    },
    /** When the developer marked the building complete (starts the defects period). */
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

developmentSchema.index({ propertyId: 1 }, { unique: true });
developmentSchema.index({ developerId: 1, zone: 1 });
developmentSchema.index({ developerId: 1, status: 1 });
developmentSchema.index({ status: 1, publishedAt: -1 });

export type DevelopmentDocument = InferSchemaType<typeof developmentSchema>;

export const Development =
  mongoose.models.Development || model<DevelopmentDocument>("Development", developmentSchema);

/** One home for sale in a development, with its price and where it stands. */
/**
 * available; held (for a client, until holdUntil, then available again by time);
 * reserved (booked: deposit recorded); sold (agreement signed); blocked or
 * withheld (kept off sale); allocated (ring-fenced for a landowner, partner or
 * bulk buyer). The unique unitId and conditional updates stop double-selling.
 */
export const SALE_UNIT_STATUSES = [
  "available",
  "held",
  "reserved",
  "sold",
  "blocked",
  "withheld",
  "allocated",
] as const;
export type SaleUnitStatus = (typeof SALE_UNIT_STATUSES)[number];

const developmentUnitSchema = new Schema(
  {
    developmentId: { type: String, required: true },
    propertyId: { type: String, required: true },
    unitId: { type: String, required: true },
    price: { type: Number, required: true, min: 1 },
    saleStatus: { type: String, enum: [...SALE_UNIT_STATUSES], default: "available" },
    buyerUserId: { type: String, default: "" },
    reservationId: { type: String, default: "" },
    soldAt: { type: Date, default: null },
    /** The price list's original price; a discount needs the developer's approval. */
    listPrice: { type: Number, min: 0, default: 0 },
    hold: {
      clientId: { type: String, default: "" },
      byUserId: { type: String, default: "" },
      at: { type: Date, default: null },
      until: { type: Date, default: null },
    },
    /** Why a unit is blocked or withheld (for example "Later phase"). */
    offSaleReason: { type: String, default: "", trim: true, maxlength: 300 },
    allocation: {
      bucket: { type: String, enum: ["", "landowner", "partner", "bulk_buyer"], default: "" },
      party: { type: String, default: "", trim: true, maxlength: 150 },
    },
  },
  { timestamps: true },
);

developmentUnitSchema.index({ unitId: 1 }, { unique: true });
developmentUnitSchema.index({ saleStatus: 1, "hold.until": 1 });
developmentUnitSchema.index({ developmentId: 1, saleStatus: 1 });

export const DevelopmentUnit =
  mongoose.models.DevelopmentUnit ||
  model<InferSchemaType<typeof developmentUnitSchema>>("DevelopmentUnit", developmentUnitSchema);

/**
 * A buyer's reservation of a unit. requested: the buyer asked; confirmed: the
 * developer recorded the deposit and the unit is reserved, with an instalment
 * plan; sold: fully paid or marked sold; cancelled / declined: let go.
 */
export const RESERVATION_STATUSES = [
  "requested",
  "confirmed",
  "sold",
  "cancelled",
  "declined",
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

/** How a buyer paid (recorded only; the platform never holds money). */
export const PAYMENT_METHODS = [
  "mpesa",
  "bank",
  "cheque",
  "cash",
  "card",
  "finance",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

const instalmentSchema = new Schema(
  {
    number: { type: Number, required: true, min: 0 },
    dueDate: { type: Date, required: true },
    /** Construction-stage plans name each payment (for example "Roof"). */
    label: { type: String, default: "", trim: true, maxlength: 100 },
    amount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, min: 0, default: 0 },
    payments: {
      type: [
        {
          amount: { type: Number, required: true, min: 0.01 },
          paidOn: { type: Date, required: true },
          method: { type: String, enum: [...PAYMENT_METHODS], required: true },
          reference: { type: String, default: "", maxlength: 100 },
          /** The receipt issued for this payment (SalesReceipt). */
          receiptId: { type: String, default: "" },
          recordedByUserId: { type: String, required: true },
          recordedAt: { type: Date, default: Date.now },
          _id: false,
        },
      ],
      default: [],
    },
  },
  { _id: false },
);

const reservationSchema = new Schema(
  {
    developmentId: { type: String, required: true },
    propertyId: { type: String, required: true },
    unitId: { type: String, required: true },
    developerId: { type: String, required: true },
    /** The buyer's member account; empty when staff booked a client without one. */
    buyerUserId: { type: String, default: "" },
    status: { type: String, enum: [...RESERVATION_STATUSES], default: "requested" },
    price: { type: Number, required: true, min: 1 },
    message: { type: String, default: "", trim: true, maxlength: 2000 },
    /** The project broker who brought the buyer, chosen by the developer. */
    brokerUserId: { type: String, default: "" },
    depositAmount: { type: Number, min: 0, default: 0 },
    /** Instalment 0 is the deposit; the rest follow the development's plan. */
    instalments: { type: [instalmentSchema], default: [] },
    confirmedAt: { type: Date, default: null },
    soldAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    closeReason: { type: String, default: "", maxlength: 500 },
    // ---- Developer sales system (CRM, client approval 2026-12-10) ----
    /** The client file (SalesClient); the buyer's account may come later. */
    clientId: { type: String, default: "" },
    /** marketplace: the member asked online; team: staff or a broker booked it. */
    source: { type: String, enum: ["marketplace", "team"], default: "marketplace" },
    createdByUserId: { type: String, default: "" },
    /** In-house sales staff credited (with the broker, if any). */
    agentUserId: { type: String, default: "" },
    /** Commission shares: staff and at most one broker; they add up to 100. */
    splits: {
      type: [
        {
          userId: { type: String, required: true },
          kind: { type: String, enum: ["staff", "broker"], required: true },
          share: { type: Number, min: 0, max: 100, required: true },
          _id: false,
        },
      ],
      default: [],
    },
    planType: {
      type: String,
      enum: ["instalments", "stages", "cash", "bank"],
      default: "instalments",
    },
    listPrice: { type: Number, min: 0, default: 0 },
    discountPercent: { type: Number, min: 0, max: 100, default: 0 },
    /** Booking-to-agreement timer: flagged (never cancelled) when it passes. */
    agreementDueAt: { type: Date, default: null },
    agreementFlaggedAt: { type: Date, default: null },
    /** Sold = the signed sale agreement is recorded (client decision). */
    agreementSignedAt: { type: Date, default: null },
    paidInFullAt: { type: Date, default: null },
    /** Earlier schedules, kept when the developer approves a revised one. */
    scheduleHistory: {
      type: [
        {
          instalments: { type: [instalmentSchema], default: [] },
          replacedAt: { type: Date, required: true },
          approvalId: { type: String, default: "" },
          reason: { type: String, default: "", maxlength: 500 },
          _id: false,
        },
      ],
      default: [],
    },
    /** Mortgage, bank or SACCO finance for the balance. */
    finance: {
      lender: { type: String, default: "", trim: true, maxlength: 150 },
      lenderType: { type: String, enum: ["", "bank", "sacco", "other"], default: "" },
      amount: { type: Number, min: 0, default: 0 },
      stage: {
        type: String,
        enum: ["", "application", "offer_letter", "undertaking", "disbursing", "disbursed"],
        default: "",
      },
      steps: {
        type: [
          {
            stage: { type: String, required: true },
            at: { type: Date, required: true },
            note: { type: String, default: "", maxlength: 500 },
            fileKey: { type: String, default: "" },
            byUserId: { type: String, default: "" },
            _id: false,
          },
        ],
        default: [],
      },
    },
    /** Conveyancing: Drafting → … → Registered (status only; the lawyer drafts). */
    conveyancing: {
      stage: {
        type: String,
        enum: [
          "",
          "drafting",
          "sent_to_buyer",
          "executed",
          "stamp_duty_paid",
          "registration",
          "registered",
        ],
        default: "",
      },
      history: {
        type: [
          {
            stage: { type: String, required: true },
            at: { type: Date, required: true },
            byUserId: { type: String, default: "" },
            note: { type: String, default: "", maxlength: 500 },
            _id: false,
          },
        ],
        default: [],
      },
    },
    /** Document checklist for this sale. */
    documents: {
      type: [
        {
          kind: { type: String, required: true },
          status: { type: String, enum: ["missing", "uploaded", "checked"], default: "missing" },
          fileKey: { type: String, default: "" },
          fileName: { type: String, default: "", maxlength: 200 },
          uploadedByUserId: { type: String, default: "" },
          uploadedAt: { type: Date, default: null },
          checkedByUserId: { type: String, default: "" },
          checkedAt: { type: Date, default: null },
          _id: false,
        },
      ],
      default: [],
    },
    /** Demand notes sent for overdue amounts (the PDF is made again from these). */
    demandNotes: {
      type: [
        {
          number: { type: String, required: true },
          at: { type: Date, required: true },
          overdue: { type: Number, required: true, min: 0 },
          payBy: { type: Date, required: true },
          byUserId: { type: String, default: "" },
          _id: false,
        },
      ],
      default: [],
    },
    /** Handover: keys may wait for the buyer's snag sign-off. */
    keysHandedAt: { type: Date, default: null },
    /** What happened to the money when a booking was cancelled. */
    cancellation: {
      outcome: { type: String, enum: ["", "refund", "forfeit", "fee"], default: "" },
      paid: { type: Number, min: 0, default: 0 },
      kept: { type: Number, min: 0, default: 0 },
      refundDue: { type: Number, min: 0, default: 0 },
      refundedAt: { type: Date, default: null },
      approvalId: { type: String, default: "" },
    },
    keysOverride: {
      byUserId: { type: String, default: "" },
      reason: { type: String, default: "", maxlength: 500 },
      at: { type: Date, default: null },
    },
  },
  { timestamps: true },
);

reservationSchema.index({ developerId: 1, status: 1, agreementDueAt: 1 });
reservationSchema.index({ clientId: 1 });
reservationSchema.index({ developerId: 1, agentUserId: 1 });

// One open reservation per unit, and one open request per buyer per unit.
reservationSchema.index(
  { unitId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ["confirmed", "sold"] } } },
);
reservationSchema.index(
  { unitId: 1, buyerUserId: 1 },
  { unique: true, partialFilterExpression: { status: "requested" } },
);
reservationSchema.index({ developmentId: 1, status: 1 });
reservationSchema.index({ buyerUserId: 1, createdAt: -1 });
reservationSchema.index({ status: 1, "instalments.dueDate": 1 });

export const Reservation =
  mongoose.models.Reservation ||
  model<InferSchemaType<typeof reservationSchema>>("Reservation", reservationSchema);

/** Progress news sent to a development's buyers. */
const progressUpdateSchema = new Schema(
  {
    developmentId: { type: String, required: true },
    developerId: { type: String, required: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    body: { type: String, default: "", trim: true, maxlength: 5000 },
    photos: { type: [String], default: [] },
  },
  { timestamps: true },
);
progressUpdateSchema.index({ developmentId: 1, createdAt: -1 });

export const ProgressUpdate =
  mongoose.models.ProgressUpdate ||
  model<InferSchemaType<typeof progressUpdateSchema>>("ProgressUpdate", progressUpdateSchema);

/** Brokers who sell a development's units, with their commission (several per project). */
const developmentBrokerSchema = new Schema(
  {
    developmentId: { type: String, required: true },
    developerId: { type: String, required: true },
    brokerUserId: { type: String, required: true },
    commissionPercent: { type: Number, required: true, min: 0.1, max: 100 },
    status: { type: String, enum: ["active", "ended"], default: "active" },
  },
  { timestamps: true },
);
developmentBrokerSchema.index(
  { developmentId: 1, brokerUserId: 1 },
  { unique: true, partialFilterExpression: { status: "active" } },
);
developmentBrokerSchema.index({ brokerUserId: 1, status: 1 });

export const DevelopmentBroker =
  mongoose.models.DevelopmentBroker ||
  model<InferSchemaType<typeof developmentBrokerSchema>>(
    "DevelopmentBroker",
    developmentBrokerSchema,
  );
