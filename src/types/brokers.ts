import type { StoredTerms } from "@/components/brokers/CommissionTermsFields";
import type { HomeCountryCode } from "@/lib/home-countries";
import type { CheckReason } from "@/lib/listing-check/rules";

export interface BidOfferView extends StoredTerms {
  by: "broker" | "owner";
  message?: string;
  at: string;
}

export interface BidView {
  _id: string;
  listingId: string;
  listingHeadline: string;
  askingRent: number;
  /** The property's currency; missing = KES. */
  currency?: string;
  propertyId: string;
  property: string;
  unitId: string;
  status: "pending" | "countered" | "accepted" | "rejected" | "withdrawn" | "expired";
  awaiting: "owner" | "broker" | null;
  expiresAt: string;
  createdAt: string;
  offers: BidOfferView[];
  decisionNote: string;
  shareCode: string;
  broker: { id: string; name: string; agency: string; tenantsBrought: number };
}

export interface BrokerListingView {
  _id: string;
  purpose: "rent" | "sale";
  title: string;
  description: string;
  propertyType: string;
  country?: HomeCountryCode;
  county: string;
  area: string;
  price: number;
  currency?: string;
  serviceCharge: number;
  depositMonths: number;
  bedrooms: number;
  bathrooms: number;
  sizeSqm: number;
  amenities: string[];
  photos: { _id: string; url: string; key?: string }[];
  exactLocation: { address: string; latitude: number | null; longitude: number | null };
  mandateDocument: { url: string; key?: string; name?: string };
  ownerContact: { name: string; phone: string };
  status: "draft" | "submitted" | "approved" | "rejected" | "expired" | "withdrawn";
  reviewNote?: string;
  approvedAt?: string | null;
  expiresAt?: string | null;
  renewals?: number;
  duplicateFlags?: number;
  submissionProblems: string[];
  /** What the automatic check found that the broker can fix. */
  check?: { reasons: CheckReason[]; personCheck: boolean };
  /** Went live through the automatic check (no person looked at it). */
  autoApproved?: boolean;
  /** System admin only: every finding and the homes it matched. */
  allReasons?: CheckReason[];
  matches?: { subject: string; id: string; title: string; place: string; why: string }[];
  updatedAt?: string;
  broker?: { name: string; email: string; phone: string; agency: string; profileStatus: string };
}

export interface PublicBrokerListing {
  id: string;
  source: "broker";
  purpose: "rent" | "sale";
  title: string;
  description: string;
  propertyType: string;
  country?: HomeCountryCode;
  county: string;
  area: string;
  price: number;
  currency?: string;
  serviceCharge: number;
  depositMonths: number;
  bedrooms: number;
  bathrooms: number;
  sizeSqm: number;
  amenities: string[];
  photos: string[];
  listedBy: string;
  approvedAt: string | null;
}
