import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { PUBLIC_EDGE_CACHE } from "@/lib/edge-cache";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { toPublicListingProjection } from "@/lib/listings";
import { connectToDatabase } from "@/lib/mongoose";
import { brokersForUnits } from "@/lib/unit-broker";
import { Listing } from "@/models/Listing";
import { ListingPublisher } from "@/models/ListingPublisher";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connectToDatabase();
  const { id } = await context.params;

  let resolvedListingId = id;
  let matchedPublisher = await ListingPublisher.findOne({
    shareCode: id,
    state: "active",
  }).lean();

  if (matchedPublisher) {
    resolvedListingId = matchedPublisher.listingId;
  }

  // Neither a share code nor a listing id: the same "not found" as a missing listing.
  if (!isValidObjectId(resolvedListingId)) {
    return NextResponse.json(
      { error: "Listing not found or no longer available" },
      { status: 404 },
    );
  }

  const listing = await Listing.findOne({
    _id: resolvedListingId,
    state: "active",
    visibility: "public",
    deletedAt: null,
  }).lean();

  if (!listing) {
    return NextResponse.json(
      { error: "Listing not found or no longer available" },
      { status: 404 },
    );
  }

  // Without a share code: the owner's own link (an approved broker's replaces it below).
  if (!matchedPublisher) {
    matchedPublisher = await ListingPublisher.findOne({
      listingId: resolvedListingId,
      state: "active",
      publisherRole: { $ne: "broker" },
    }).lean();
  }

  const [property, unit] = await Promise.all([
    Property.findOne({
      _id: listing.propertyId,
      deletedAt: null,
    }).lean(),
    Unit.findOne({
      _id: listing.unitId,
      deletedAt: null,
    }).lean(),
  ]);

  if (!property || !unit) {
    return NextResponse.json({ error: "Listing details unavailable" }, { status: 404 });
  }

  // One broker per unit: once approved, the home is listed in their name and
  // applying credits them, unless someone came through a share link.
  const broker = isBrokerBidsEnabled()
    ? ((
        await brokersForUnits([
          { _id: unit._id, propertyId: unit.propertyId, blockId: unit.blockId },
        ])
      ).get(String(unit._id)) ?? null)
    : null;
  const viaShareLink = matchedPublisher?.shareCode === id;
  const publisher =
    broker?.shareCode && !viaShareLink
      ? { shareCode: broker.shareCode, publisherRole: "broker" as const }
      : matchedPublisher;

  const projection = toPublicListingProjection(
    listing as Parameters<typeof toPublicListingProjection>[0],
    property,
    unit,
    publisher,
    broker,
  );

  return NextResponse.json(
    { listing: projection },
    { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } },
  );
}
