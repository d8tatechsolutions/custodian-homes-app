import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { type BrokerListingDoc, toPublicBrokerListing } from "@/lib/broker-listings";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { connectToDatabase } from "@/lib/mongoose";
import { maxPriceCondition } from "@/lib/price-filter";
import { rateLimit } from "@/lib/rate-limit";
import { brokerNamesFor } from "@/lib/sale-public";
import {
  type SaleCard,
  type SaleListingDoc,
  saleSearchPattern,
  toPublicSaleListing,
} from "@/lib/sales";
import { BrokerListing } from "@/models/BrokerListing";
import { BrokerProfile } from "@/models/BrokerProfile";
import { SaleListing } from "@/models/SaleListing";

const PER_SOURCE = 100;

/**
 * The Marketplace: homes for sale (client decision 2026-12-02), from owners
 * on the platform and from brokers' own listings, newest first. Filters:
 * `search` (title or area), `county`, `maxPrice` (in `currency`, KES by
 * default), `propertyType`.
 * Rentals live on Find a Home.
 */
export async function GET(request: NextRequest) {
  if (!isBrokerBidsEnabled()) return NextResponse.json({ data: [] });
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 60 });
  if (limit instanceof NextResponse) return limit;
  await connectToDatabase();

  const params = request.nextUrl.searchParams;
  const now = new Date();
  const common: Record<string, unknown> = { status: "approved", expiresAt: { $gt: now } };
  const search = saleSearchPattern(params.get("search"));
  if (search) common.$or = [{ title: search }, { area: search }];
  const county = saleSearchPattern(params.get("county"));
  if (county) common.county = county;
  const type = saleSearchPattern(params.get("propertyType"));
  if (type) common.propertyType = type;
  const maxPrice = Number(params.get("maxPrice"));
  if (Number.isFinite(maxPrice) && maxPrice > 0) {
    common.$and = [await maxPriceCondition(maxPrice, params.get("currency"))];
  }

  const [owned, brokered] = await Promise.all([
    SaleListing.find(common).sort({ approvedAt: -1 }).limit(PER_SOURCE).lean() as Promise<
      SaleListingDoc[]
    >,
    BrokerListing.find({ ...common, purpose: "sale" })
      .sort({ approvedAt: -1 })
      .limit(PER_SOURCE)
      .lean() as Promise<BrokerListingDoc[]>,
  ]);

  const [saleBrokers, agencies] = await Promise.all([
    brokerNamesFor(owned.map((o) => o.broker?.userId ?? "").filter(Boolean)),
    BrokerProfile.find({ userId: { $in: brokered.map((b) => b.brokerUserId) } })
      .select("userId agencyName")
      .lean() as Promise<{ userId: string; agencyName?: string }[]>,
  ]);
  const agency = new Map(agencies.map((p) => [p.userId, p.agencyName ?? ""]));

  const cards: SaleCard[] = [
    ...owned.map((doc) => {
      const pub = toPublicSaleListing(doc, {
        brokerName: saleBrokers.get(doc.broker?.userId ?? "") ?? "",
      });
      return {
        id: pub.id,
        source: "owner" as const,
        href: `/marketplace/sale/${pub.id}`,
        title: pub.title,
        county: pub.county,
        area: pub.area,
        price: pub.price,
        currency: pub.currency,
        bedrooms: pub.bedrooms,
        bathrooms: pub.bathrooms,
        photo: pub.photos[0] ?? "",
        propertyType: pub.propertyType ?? "",
        listedBy: pub.listedBy,
        approvedAt: pub.approvedAt,
      };
    }),
    ...brokered.map((doc) => {
      const pub = toPublicBrokerListing(doc, { agency: agency.get(doc.brokerUserId) });
      return {
        id: pub.id,
        source: "broker" as const,
        href: `/marketplace/broker/${pub.id}`,
        title: pub.title,
        county: pub.county,
        area: pub.area,
        price: pub.price,
        currency: pub.currency,
        bedrooms: pub.bedrooms,
        bathrooms: pub.bathrooms,
        photo: pub.photos[0] ?? "",
        propertyType: pub.propertyType ?? "",
        listedBy: pub.listedBy,
        approvedAt: pub.approvedAt,
      };
    }),
  ].sort((a, b) => (b.approvedAt ?? "").localeCompare(a.approvedAt ?? ""));

  return NextResponse.json({ data: cards }, { headers: { "Cache-Control": "public, max-age=60" } });
}
