import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { propertyTitleMap } from "@/app/api/v1/_helpers";
import { requireSystemAdmin } from "@/lib/system-admin-guard";
import { BrokerListing } from "@/models/BrokerListing";
import { Listing } from "@/models/Listing";
import { ListingFlag } from "@/models/ListingFlag";
import { Property } from "@/models/Property";
import { SaleListing } from "@/models/SaleListing";

/**
 * Flags point at listings by key: a rental listing id, or `bl:` (broker
 * listing), `sl:` (home for sale) or `p:` (property on Find a Home) + id.
 */
async function listingNames(
  keys: string[],
): Promise<Map<string, { headline: string; state: string }>> {
  const groups: Record<"listing" | "bl" | "sl" | "p", string[]> = {
    listing: [],
    bl: [],
    sl: [],
    p: [],
  };
  for (const key of keys) {
    const [prefix, id] = key.includes(":") ? key.split(":") : ["listing", key];
    if (!isValidObjectId(id)) continue;
    if (prefix === "bl" || prefix === "sl" || prefix === "p" || prefix === "listing") {
      groups[prefix].push(id);
    }
  }
  const [rentals, brokers, sales, properties] = await Promise.all([
    groups.listing.length
      ? (Listing.find({ _id: { $in: groups.listing } })
          .select("headline state")
          .lean() as Promise<{ _id: unknown; headline: string; state: string }[]>)
      : [],
    groups.bl.length
      ? (BrokerListing.find({ _id: { $in: groups.bl } })
          .select("title status")
          .lean() as Promise<{ _id: unknown; title: string; status: string }[]>)
      : [],
    groups.sl.length
      ? (SaleListing.find({ _id: { $in: groups.sl } })
          .select("title status")
          .lean() as Promise<{ _id: unknown; title: string; status: string }[]>)
      : [],
    groups.p.length
      ? (Property.find({ _id: { $in: groups.p } })
          .select("title published")
          .lean() as Promise<{ _id: unknown; title: string; published?: boolean }[]>)
      : [],
  ]);
  const out = new Map<string, { headline: string; state: string }>();
  for (const r of rentals) out.set(String(r._id), { headline: r.headline, state: r.state });
  for (const r of brokers) out.set(`bl:${String(r._id)}`, { headline: r.title, state: r.status });
  for (const r of sales) out.set(`sl:${String(r._id)}`, { headline: r.title, state: r.status });
  for (const r of properties) {
    out.set(`p:${String(r._id)}`, {
      headline: r.title,
      state: r.published ? "published" : "unpublished",
    });
  }
  return out;
}

/** Possible duplicate listings for the system-admin (`?status=open|all`). */
export async function GET(request: NextRequest) {
  const actor = await requireSystemAdmin(request);
  if (actor instanceof NextResponse) return actor;
  const status = request.nextUrl.searchParams.get("status") ?? "open";
  const filter = status === "all" ? {} : { status: "open" };
  const flags = (await ListingFlag.find(filter).sort({ createdAt: -1 }).limit(300).lean()) as {
    _id: unknown;
    listingId: string;
    matchedListingId: string;
    propertyId: string;
    matchedPropertyId: string;
    url: string;
    matchedUrl: string;
    distance: number;
    status: string;
    createdAt: Date;
  }[];
  const byKey = await listingNames([
    ...new Set(flags.flatMap((f) => [f.listingId, f.matchedListingId])),
  ]);
  // Broker listings use their `bl:` key as the property; only real property ids are looked up.
  const titles = await propertyTitleMap(
    [...new Set(flags.flatMap((f) => [f.propertyId, f.matchedPropertyId]))].filter((id) =>
      isValidObjectId(id),
    ),
  );
  return NextResponse.json({
    data: flags.map((f) => ({
      ...f,
      _id: String(f._id),
      listing: {
        headline: byKey.get(f.listingId)?.headline ?? "",
        state: byKey.get(f.listingId)?.state ?? "",
      },
      matchedListing: {
        headline: byKey.get(f.matchedListingId)?.headline ?? "",
        state: byKey.get(f.matchedListingId)?.state ?? "",
      },
      property: titles.get(f.propertyId) ?? "",
      matchedProperty: titles.get(f.matchedPropertyId) ?? "",
    })),
  });
}
