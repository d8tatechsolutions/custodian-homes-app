import type { ListingCheckInput } from "./index";
import { type CheckReason, isListerVisible } from "./rules";

/** What each kind of listing gives the automatic check. */

export function saleCheckInput(
  doc: {
    _id: unknown;
    ownerId: string;
    propertyId: string;
    title: string;
    description?: string | null;
    area: string;
    county: string;
    photos?: { url: string }[] | null;
    reviewHold?: boolean | null;
  },
  property: { title?: string; location?: string } | null,
): ListingCheckInput {
  const id = String(doc._id);
  return {
    subject: "sale",
    id,
    listerId: doc.ownerId,
    texts: { name: doc.title, description: doc.description ?? "", area: doc.area },
    photos: (doc.photos ?? []).map((p) => p.url),
    // Namespaced so sale listings never collide with rental or broker listings;
    // compared with every other property (never the owner's own one).
    photoKey: `sl:${id}`,
    photoPropertyKey: doc.propertyId,
    sameHome: {
      kind: "sale",
      propertyId: doc.propertyId,
      names: [doc.title, property?.title ?? ""].filter(Boolean),
      place: doc.area || property?.location || doc.county,
    },
    hold: Boolean(doc.reviewHold),
  };
}

export function brokerCheckInput(doc: {
  _id: unknown;
  brokerUserId: string;
  purpose: "rent" | "sale";
  title: string;
  description?: string | null;
  area: string;
  county: string;
  photos?: { url: string }[] | null;
  exactLocation?: { address?: string | null } | null;
  ownerContact?: { phone?: string | null } | null;
  reviewHold?: boolean | null;
}): ListingCheckInput {
  const id = String(doc._id);
  const key = `bl:${id}`;
  return {
    subject: "broker",
    id,
    listerId: doc.brokerUserId,
    texts: { name: doc.title, description: doc.description ?? "", area: doc.area },
    photos: (doc.photos ?? []).map((p) => p.url),
    photoKey: key,
    photoPropertyKey: key,
    sameHome: {
      kind: "broker",
      purpose: doc.purpose,
      brokerUserId: doc.brokerUserId,
      names: [doc.title],
      place: doc.area || doc.county,
      address: doc.exactLocation?.address ?? "",
      ownerPhone: doc.ownerContact?.phone ?? "",
    },
    hold: Boolean(doc.reviewHold),
  };
}

export function propertyCheckInput(doc: {
  _id: unknown;
  ownerId?: string | null;
  title: string;
  location: string;
  description?: string | null;
  images?: string[] | null;
  listingCheck?: { hold?: boolean | null } | null;
}): ListingCheckInput {
  const id = String(doc._id);
  return {
    subject: "property",
    id,
    listerId: doc.ownerId || "unknown",
    texts: { name: doc.title, description: doc.description ?? "", location: doc.location },
    photos: doc.images ?? [],
    photoKey: `p:${id}`,
    photoPropertyKey: id,
    sameHome: { kind: "property", names: [doc.title], place: doc.location },
    hold: Boolean(doc.listingCheck?.hold),
  };
}

/** The reasons the lister may see, and whether a person is checking anything else. */
export function listerView(reasons: CheckReason[] | null | undefined) {
  const all = reasons ?? [];
  const visible = all
    .filter(isListerVisible)
    .map((r) => ({ code: r.code, field: r.field, count: r.count }));
  return { reasons: visible, personCheck: visible.length < all.length };
}

/** Number of photos matching another home, for the older `duplicateFlags` field. */
export function duplicatePhotoCount(reasons: CheckReason[]): number {
  return reasons.find((r) => r.code === "duplicate_photo")?.count ?? 0;
}
