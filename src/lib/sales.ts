import { randomBytes } from "node:crypto";
import { z } from "zod";
import { CURRENCY_CODES, type CurrencyCode, currencyOf, roundFor } from "@/lib/currency";
import { HOME_COUNTRY_CODES } from "@/lib/home-countries";
import { AUTO_REVIEWER, type CheckReason } from "@/lib/listing-check/rules";
import { listerView } from "@/lib/listing-check/subjects";
import { isPropertyImageUrl, PROPERTY_IMAGE_ERROR } from "@/lib/upload-rules";
import { SALE_REQUEST_LIFETIME_DAYS } from "@/models/SaleBrokerRequest";
import type { SaleCommissionStatus } from "@/models/SaleCommission";
import {
  MIN_SALE_LISTING_PHOTOS,
  SALE_LISTING_LIFETIME_DAYS,
  type SaleListingStatus,
} from "@/models/SaleListing";

/**
 * Homes for sale by their owners (client decisions 2026-12-02): the
 * Marketplace is for buying, Find a Home for renting. Pure helpers here;
 * the routes do the database work.
 */

const photo = z.object({
  url: z.string().trim().max(500).refine(isPropertyImageUrl, PROPERTY_IMAGE_ERROR),
  key: z.string().trim().max(200).optional().default(""),
});

/** What the owner fills in. The home (property, unit) is fixed once created. */
export const saleListingFields = z.object({
  title: z.string().trim().min(3, "Add a title").max(150),
  description: z.string().trim().max(5000).optional().default(""),
  propertyType: z.string().trim().max(60).optional().default(""),
  // Launch countries only (decision 2026-12-10).
  country: z.enum(HOME_COUNTRY_CODES, { message: "Choose a country from the list" }).optional(),
  county: z.string().trim().min(2, "Enter the county").max(80),
  area: z.string().trim().min(2, "Enter the area / estate").max(120),
  price: z.coerce.number().finite().int().min(1, "Enter the asking price").max(100_000_000_000),
  /** The country's currency or USD (checked against the country by the route). */
  currency: z.enum(CURRENCY_CODES).optional(),
  bedrooms: z.coerce.number().int().min(0).max(1000).optional().default(0),
  bathrooms: z.coerce.number().int().min(0).max(1000).optional().default(0),
  sizeSqm: z.coerce.number().finite().min(0).max(10_000_000).optional().default(0),
  amenities: z.array(z.string().trim().min(1).max(60)).max(40).optional().default([]),
  photos: z.array(photo).max(20).optional().default([]),
});
export type SaleListingFields = z.infer<typeof saleListingFields>;

export const saleListingCreate = saleListingFields.extend({
  propertyId: z.string().trim().min(1).max(64),
  /** Empty or missing = the whole property. */
  unitId: z.string().trim().max(64).optional().default(""),
});

/** A commission rate in basis points: above 0 (client rule), at most 100%. */
export const saleRate = z.coerce
  .number()
  .int()
  .min(1, "Enter a rate above 0")
  .max(10000, "The rate can't be more than 100%");

export interface SaleListingDoc extends SaleListingFields {
  _id: unknown;
  ownerId: string;
  propertyId: string;
  unitId: string;
  status: SaleListingStatus;
  submittedAt?: Date | null;
  reviewedByUserId?: string;
  reviewedAt?: Date | null;
  reviewNote?: string;
  approvedAt?: Date | null;
  expiresAt?: Date | null;
  renewals?: number;
  duplicateFlags?: number;
  checkReasons?: CheckReason[];
  checkedAt?: Date | null;
  reviewHold?: boolean;
  broker?: {
    userId?: string;
    rateBps?: number;
    shareCode?: string;
    requestId?: string;
    approvedAt?: Date | null;
  };
  sold?: { at?: Date | null; finalPrice?: number; viaBroker?: boolean; brokerUserId?: string };
  createdAt?: Date;
  updatedAt?: Date;
}

/** What still blocks sending it for review. */
export function saleSubmissionProblems(
  doc: Pick<SaleListingDoc, "photos" | "title" | "price" | "county" | "area">,
): string[] {
  const problems: string[] = [];
  if ((doc.photos ?? []).length < MIN_SALE_LISTING_PHOTOS) {
    problems.push(`Add at least ${MIN_SALE_LISTING_PHOTOS} photos`);
  }
  if (!doc.title || doc.title.trim().length < 3) problems.push("Add a title");
  if (!doc.price || doc.price < 1) problems.push("Enter the asking price");
  if (!doc.county) problems.push("Enter the county");
  if (!doc.area) problems.push("Enter the area / estate");
  return problems;
}

/** Statuses the owner may edit (an edit to a live listing sends it back for review). */
export const EDITABLE_SALE_STATUSES: readonly SaleListingStatus[] = [
  "draft",
  "rejected",
  "submitted",
  "approved",
  "expired",
];

const DAY = 24 * 60 * 60 * 1000;

export function saleExpiryFromNow(now = new Date()): Date {
  return new Date(now.getTime() + SALE_LISTING_LIFETIME_DAYS * DAY);
}

export function saleRequestExpiryFromNow(now = new Date()): Date {
  return new Date(now.getTime() + SALE_REQUEST_LIFETIME_DAYS * DAY);
}

/** Live on the Marketplace right now. */
export function isSaleLive(
  doc: Pick<SaleListingDoc, "status" | "expiresAt">,
  now = new Date(),
): boolean {
  return (
    doc.status === "approved" && Boolean(doc.expiresAt) && new Date(doc.expiresAt as Date) > now
  );
}

/** Commission: rate × final sale price, rounded to what the currency uses (whole shillings, cents). */
export function saleCommissionAmount(
  finalPrice: number,
  rateBps: number,
  currency?: string,
): number {
  if (!Number.isFinite(finalPrice) || !Number.isFinite(rateBps)) return 0;
  if (finalPrice <= 0 || rateBps <= 0) return 0;
  return roundFor(currency, (finalPrice * rateBps) / 10000);
}

/** "3%" / "2.5%" from basis points. */
export function ratePercent(rateBps: number): string {
  const value = (rateBps ?? 0) / 100;
  return `${Number.isInteger(value) ? value : value.toFixed(2).replace(/0$/, "")}%`;
}

/** User text made safe for a Mongo regex, capped at 100 characters. */
export function saleSearchPattern(value: string | null | undefined): RegExp | null {
  const text = (value ?? "").trim().slice(0, 100);
  if (!text) return null;
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

/** Unguessable code for the broker's share link (`/marketplace/sale/<id>?ref=<code>`). */
export function newSaleShareCode(): string {
  return `ks-${randomBytes(6).toString("hex")}`;
}

/** Who may move a sale commission, and to what (owner, broker, system admin). */
export type SaleCommissionAction = "mark_paid" | "confirm" | "dispute" | "resolve";

export function allowedCommissionMove(
  status: SaleCommissionStatus,
  action: SaleCommissionAction,
  actor: "owner" | "broker" | "system-admin",
): boolean {
  switch (action) {
    case "mark_paid":
      return actor === "owner" && status === "owed";
    case "confirm":
      return actor === "broker" && status === "paid";
    case "dispute":
      return actor === "broker" && (status === "owed" || status === "paid");
    case "resolve":
      return actor === "system-admin" && status === "disputed";
    default:
      return false;
  }
}

/** Public projection: no owner id, review notes, broker rate or share code. */
export function toPublicSaleListing(doc: SaleListingDoc, extra: { brokerName?: string } = {}) {
  return {
    id: String(doc._id),
    source: "owner" as const,
    purpose: "sale" as const,
    title: doc.title,
    description: doc.description,
    propertyType: doc.propertyType,
    county: doc.county,
    area: doc.area,
    price: doc.price,
    currency: currencyOf(doc.currency),
    bedrooms: doc.bedrooms,
    bathrooms: doc.bathrooms,
    sizeSqm: doc.sizeSqm,
    amenities: doc.amenities ?? [],
    photos: (doc.photos ?? []).map((p) => p.url),
    wholeProperty: !doc.unitId,
    /** "Listed by <broker>" when a broker is helping to sell it; else the owner. */
    listedBy: extra.brokerName || "",
    approvedAt: doc.approvedAt ? new Date(doc.approvedAt).toISOString() : null,
  };
}
export type PublicSaleListing = ReturnType<typeof toPublicSaleListing>;

/** A Marketplace card: an owner's home for sale or a broker's sale listing. */
export interface SaleCard {
  id: string;
  source: "owner" | "broker";
  href: string;
  title: string;
  county: string;
  area: string;
  price: number;
  currency: CurrencyCode;
  bedrooms: number;
  bathrooms: number;
  photo: string;
  propertyType: string;
  listedBy: string;
  approvedAt: string | null;
}

/** Owner / system-admin projection. */
export function toOwnerSaleListing(doc: SaleListingDoc, now = new Date()) {
  const expired = doc.status === "approved" && doc.expiresAt && new Date(doc.expiresAt) <= now;
  return {
    _id: String(doc._id),
    ownerId: doc.ownerId,
    propertyId: doc.propertyId,
    unitId: doc.unitId ?? "",
    title: doc.title,
    description: doc.description ?? "",
    propertyType: doc.propertyType ?? "",
    county: doc.county,
    area: doc.area,
    price: doc.price,
    currency: currencyOf(doc.currency),
    bedrooms: doc.bedrooms ?? 0,
    bathrooms: doc.bathrooms ?? 0,
    sizeSqm: doc.sizeSqm ?? 0,
    amenities: doc.amenities ?? [],
    photos: (doc.photos ?? []).map((p) => ({ url: p.url, key: p.key ?? "" })),
    status: expired ? ("expired" as const) : doc.status,
    submittedAt: doc.submittedAt ?? null,
    reviewNote: doc.reviewNote ?? "",
    approvedAt: doc.approvedAt ?? null,
    expiresAt: doc.expiresAt ?? null,
    renewals: doc.renewals ?? 0,
    duplicateFlags: doc.duplicateFlags ?? 0,
    /** What the automatic check found that the owner can fix, and whether a person is checking. */
    check: listerView(doc.checkReasons),
    autoApproved: doc.reviewedByUserId === AUTO_REVIEWER,
    broker: doc.broker?.userId
      ? {
          userId: doc.broker.userId,
          rateBps: doc.broker.rateBps ?? 0,
          shareCode: doc.broker.shareCode ?? "",
          approvedAt: doc.broker.approvedAt ?? null,
        }
      : null,
    sold: doc.status === "sold" ? (doc.sold ?? null) : null,
    submissionProblems: saleSubmissionProblems(doc),
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null,
  };
}
export type OwnerSaleListing = ReturnType<typeof toOwnerSaleListing>;

/** What a broker sees of a sale listing they are (or may become) the broker of. */
export function toBrokerSaleListing(doc: SaleListingDoc, brokerUserId: string) {
  const mine = doc.broker?.userId === brokerUserId;
  return {
    ...toPublicSaleListing(doc),
    status: doc.status,
    expiresAt: doc.expiresAt ?? null,
    hasBroker: Boolean(doc.broker?.userId),
    mine,
    rateBps: mine ? (doc.broker?.rateBps ?? 0) : 0,
    shareUrl:
      mine && doc.broker?.shareCode
        ? `/marketplace/sale/${String(doc._id)}?ref=${doc.broker.shareCode}`
        : null,
  };
}
export type BrokerSaleListing = ReturnType<typeof toBrokerSaleListing>;
