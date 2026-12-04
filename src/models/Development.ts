import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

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
  },
  { timestamps: true },
);

developmentSchema.index({ propertyId: 1 }, { unique: true });
developmentSchema.index({ developerId: 1, status: 1 });
developmentSchema.index({ status: 1, publishedAt: -1 });

export type DevelopmentDocument = InferSchemaType<typeof developmentSchema>;

export const Development =
  mongoose.models.Development || model<DevelopmentDocument>("Development", developmentSchema);

/** One home for sale in a development, with its price and where it stands. */
export const SALE_UNIT_STATUSES = ["available", "reserved", "sold"] as const;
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
  },
  { timestamps: true },
);

developmentUnitSchema.index({ unitId: 1 }, { unique: true });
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

const instalmentSchema = new Schema(
  {
    number: { type: Number, required: true, min: 0 },
    dueDate: { type: Date, required: true },
    amount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, min: 0, default: 0 },
    payments: {
      type: [
        {
          amount: { type: Number, required: true, min: 0.01 },
          paidOn: { type: Date, required: true },
          method: { type: String, enum: ["mpesa", "bank", "cash", "other"], required: true },
          reference: { type: String, default: "", maxlength: 100 },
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
    buyerUserId: { type: String, required: true },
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
  },
  { timestamps: true },
);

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
