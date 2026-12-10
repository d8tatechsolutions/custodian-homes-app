import { isValidObjectId } from "mongoose";
import { NextResponse } from "next/server";
import type { ListingActor } from "@/lib/broker-listing-access";
import type { SaleListingDoc } from "@/lib/sales";
import { Property } from "@/models/Property";
import { SaleListing } from "@/models/SaleListing";
import { Unit } from "@/models/Unit";

export {
  guardWrite,
  listingActor as saleActor,
  requireVerifiedBroker,
} from "@/lib/broker-listing-access";

/** Only owners (role `admin`, shown as Owner) sell their homes. */
export function requireOwner(actor: ListingActor): NextResponse | null {
  if (actor.role !== "admin") {
    return NextResponse.json({ error: "Only owners can sell their homes" }, { status: 403 });
  }
  return null;
}

/** The owner's own sale listing, or any one for the system admin. */
export async function loadSaleForOwner(
  actor: ListingActor,
  id: string,
): Promise<SaleListingDoc | NextResponse> {
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid listing id" }, { status: 400 });
  }
  const doc = (await SaleListing.findById(id).lean()) as SaleListingDoc | null;
  if (!doc || (actor.role !== "system-admin" && doc.ownerId !== actor.userId)) {
    return NextResponse.json({ error: "Listing not found" }, { status: 404 });
  }
  return doc;
}

export interface OwnedHome {
  property: {
    _id: unknown;
    title?: string;
    type?: string;
    location?: string;
    country?: string;
    description?: string;
    images?: string[];
    amenities?: string[];
    beds?: number;
    baths?: number;
    area?: number;
  };
  unit: {
    _id: unknown;
    name?: string;
    beds?: number;
    baths?: number;
    area?: number;
    floorLevel?: number;
    floorLabel?: string;
  } | null;
}

/** The property (and unit) when the owner owns it; a 404 otherwise. */
export async function loadOwnedHome(
  ownerId: string,
  propertyId: string,
  unitId: string,
): Promise<OwnedHome | NextResponse> {
  if (!isValidObjectId(propertyId) || (unitId && !isValidObjectId(unitId))) {
    return NextResponse.json({ error: "Home not found" }, { status: 404 });
  }
  const property = (await Property.findOne({ _id: propertyId, ownerId, deletedAt: null })
    .select("title type location country description images amenities beds baths area")
    .lean()) as OwnedHome["property"] | null;
  if (!property) return NextResponse.json({ error: "Home not found" }, { status: 404 });
  if (!unitId) return { property, unit: null };
  const unit = (await Unit.findOne({ _id: unitId, propertyId, deletedAt: null })
    .select("name beds baths area floorLevel floorLabel")
    .lean()) as OwnedHome["unit"];
  if (!unit) return NextResponse.json({ error: "Home not found" }, { status: 404 });
  return { property, unit };
}
