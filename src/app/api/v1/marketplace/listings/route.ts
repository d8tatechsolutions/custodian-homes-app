import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { PUBLIC_EDGE_CACHE } from "@/lib/edge-cache";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { toPublicListingProjection } from "@/lib/listings";
import { connectToDatabase } from "@/lib/mongoose";
import { parsePagination } from "@/lib/pagination";
import { brokersForUnits } from "@/lib/unit-broker";
import { Listing } from "@/models/Listing";
import { ListingPublisher } from "@/models/ListingPublisher";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function emptyResponse(page: number, limit: number) {
  return NextResponse.json({
    listings: [],
    total: 0,
    page,
    limit,
    totalPages: 0,
  });
}

export async function GET(request: NextRequest) {
  await connectToDatabase();

  const { page, limit } = parsePagination({
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    limit: request.nextUrl.searchParams.get("limit") ?? "20",
  });
  const skip = (page - 1) * limit;

  // Free-text filters are capped at 100 characters (public endpoint).
  const search = (
    request.nextUrl.searchParams.get("search") ||
    request.nextUrl.searchParams.get("q") ||
    ""
  ).slice(0, 100);
  const county = (
    request.nextUrl.searchParams.get("county") ||
    request.nextUrl.searchParams.get("location") ||
    ""
  ).slice(0, 100);
  const propertyType = (request.nextUrl.searchParams.get("propertyType") ?? "").slice(0, 100);
  const minRent = request.nextUrl.searchParams.get("minRent");
  const maxRent = request.nextUrl.searchParams.get("maxRent");
  const beds = request.nextUrl.searchParams.get("beds");

  const isPublic = { state: "active", visibility: "public", deletedAt: null };
  const query: Record<string, unknown> = { ...isPublic };

  if (minRent || maxRent) {
    const rentQuery: Record<string, number> = {};
    if (minRent && !Number.isNaN(Number(minRent))) rentQuery.$gte = Number(minRent);
    if (maxRent && !Number.isNaN(Number(maxRent))) rentQuery.$lte = Number(maxRent);
    if (Object.keys(rentQuery).length > 0) query.askingRent = rentQuery;
  }

  if (search) {
    query.$or = [
      { headline: { $regex: escapeRegex(search), $options: "i" } },
      { description: { $regex: escapeRegex(search), $options: "i" } },
    ];
  }

  // Push county/propertyType filters into the DB query via Property lookup.
  if (county || propertyType) {
    // Only homes that are listed, never the whole platform's.
    const listed: unknown[] = await Listing.distinct("propertyId", isPublic);
    const propertyConditions: Record<string, unknown> = {
      _id: { $in: listed.filter((id) => isValidObjectId(id)) },
      deletedAt: null,
    };
    if (county) {
      propertyConditions.location = { $regex: escapeRegex(county), $options: "i" };
    }
    if (propertyType) {
      propertyConditions.type = { $regex: `^${escapeRegex(propertyType)}$`, $options: "i" };
    }
    const matchingProperties = await Property.find(propertyConditions).select("_id").lean();
    const propertyIds = matchingProperties.map((p) => String(p._id));
    if (propertyIds.length === 0) {
      return emptyResponse(page, limit);
    }
    query.propertyId = { $in: propertyIds };
  }

  // Push beds filter into the DB query via Unit lookup.
  if (beds !== null && beds !== undefined && beds !== "") {
    const bedCount = Number(beds);
    if (!Number.isNaN(bedCount)) {
      const listed: unknown[] = await Listing.distinct("unitId", isPublic);
      const matchingUnits = await Unit.find({
        _id: { $in: listed.filter((id) => isValidObjectId(id)) },
        beds: bedCount,
        deletedAt: null,
      })
        .select("_id")
        .lean();
      const unitIds = matchingUnits.map((u) => String(u._id));
      if (unitIds.length === 0) {
        return emptyResponse(page, limit);
      }
      query.unitId = { $in: unitIds };
    }
  }

  const [total, rawListings] = await Promise.all([
    Listing.countDocuments(query),
    Listing.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  if (rawListings.length === 0) {
    return emptyResponse(page, limit);
  }

  const propertyIds = [...new Set(rawListings.map((l) => String(l.propertyId)))];
  const unitIds = [...new Set(rawListings.map((l) => String(l.unitId)))];
  const listingIds = [...new Set(rawListings.map((l) => String(l._id)))];

  const [properties, units, publishers] = await Promise.all([
    Property.find({ _id: { $in: propertyIds }, deletedAt: null }).lean(),
    Unit.find({ _id: { $in: unitIds }, deletedAt: null }).lean(),
    ListingPublisher.find({
      listingId: { $in: listingIds },
      state: "active",
    }).lean(),
  ]);

  const propertyMap = new Map(properties.map((p) => [String(p._id), p]));
  const unitMap = new Map(units.map((u) => [String(u._id), u]));
  // The owner's own link unless a broker is approved for the unit (decision 2026-12-02).
  const ownerPublisherMap = new Map(
    publishers
      .filter((pub) => pub.publisherRole !== "broker")
      .map((pub) => [String(pub.listingId), pub]),
  );
  const brokers = isBrokerBidsEnabled()
    ? await brokersForUnits(
        units.map((u) => ({ _id: u._id, propertyId: u.propertyId, blockId: u.blockId })),
      )
    : new Map();

  const projected = rawListings.map((listing) => {
    const property = propertyMap.get(String(listing.propertyId)) || {};
    const unit = unitMap.get(String(listing.unitId)) || {};
    const broker = brokers.get(String(listing.unitId)) ?? null;
    const publisher = broker?.shareCode
      ? { shareCode: broker.shareCode, publisherRole: "broker" as const }
      : (ownerPublisherMap.get(String(listing._id)) ?? null);

    return toPublicListingProjection(
      listing as Parameters<typeof toPublicListingProjection>[0],
      property,
      unit,
      publisher,
      broker,
    );
  });

  const totalPages = Math.ceil(total / limit);

  return NextResponse.json(
    {
      listings: projected,
      total,
      page,
      limit,
      totalPages,
    },
    { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } },
  );
}
