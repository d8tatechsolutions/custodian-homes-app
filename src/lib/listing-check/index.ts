import { connectToDatabase } from "@/lib/mongoose";
import { BrokerListing } from "@/models/BrokerListing";
import { type CheckSubject, ListingCheck } from "@/models/ListingCheck";
import { ListingFlag } from "@/models/ListingFlag";
import { Property } from "@/models/Property";
import { SaleListing } from "@/models/SaleListing";
import { fingerprintListingPhotos, flagDuplicatePhotos } from "../listing-fingerprint";
import {
  type CheckReason,
  type CheckTexts,
  namePattern,
  normalizeName,
  phoneKey,
  samePlace,
  textAndNameReasons,
  uniqueReasons,
} from "./rules";

/**
 * The automatic listing check (client decision 2026-12-03). It replaces the
 * system admin's approval for owners' homes for sale, brokers' own listings
 * and owners publishing a property on Find a Home:
 *
 * - nothing found → the listing goes live at once (`reviewedByUserId: AUTO_REVIEWER`);
 * - anything found, or anything that could not be checked → it waits for a
 *   person at Custodian Homes, with the reasons.
 *
 * It compares only with data on the platform. Any error counts as a finding:
 * a listing never goes live because a check failed to run.
 */

export { AUTO_REVIEWER } from "./rules";

/** Open = could be live now or soon. */
const OPEN = ["submitted", "approved"];
const MAX_MATCHES = 20;

export type SameHomeQuery =
  | {
      kind: "sale";
      /** Ignored: the owner's own property and its units. */
      propertyId: string;
      names: string[];
      place: string;
    }
  | {
      kind: "broker";
      purpose: "rent" | "sale";
      brokerUserId: string;
      names: string[];
      place: string;
      address: string;
      ownerPhone: string;
    }
  | { kind: "property"; names: string[]; place: string };

export interface ListingCheckInput {
  subject: CheckSubject;
  id: string;
  listerId: string;
  texts: CheckTexts;
  photos: string[];
  /** Fingerprint keys: photos are compared with every OTHER `photoPropertyKey`. */
  photoKey: string;
  photoPropertyKey: string;
  sameHome: SameHomeQuery;
  /** The system admin rejected or took it down before: a person must look again. */
  hold: boolean;
}

export interface SameHomeMatch {
  subject: CheckSubject;
  id: string;
  title: string;
  place: string;
  why: "name" | "address" | "owner_phone";
}

export interface ListingCheckResult {
  passed: boolean;
  reasons: CheckReason[];
  matches: SameHomeMatch[];
}

type Row = { _id: unknown; title?: string; area?: string; county?: string; location?: string };

function patternsFor(names: string[]): RegExp[] {
  const seen = new Set<string>();
  const out: RegExp[] = [];
  for (const name of names) {
    const key = normalizeName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const pattern = namePattern(name);
    if (pattern) out.push(pattern);
  }
  return out;
}

function nameMatches(names: string[], title: string | undefined): boolean {
  const target = normalizeName(title ?? "");
  return Boolean(target) && names.some((n) => normalizeName(n) === target);
}

/** Other live or pending listings, and other properties, that look like the same home. */
export async function findSameHome(query: SameHomeQuery, selfId: string): Promise<SameHomeMatch[]> {
  const patterns = patternsFor(query.names);
  const titleFilter = patterns.length > 0 ? { $or: patterns.map((p) => ({ title: p })) } : null;
  const matches: SameHomeMatch[] = [];
  const add = (subject: CheckSubject, row: Row, place: string, why: SameHomeMatch["why"]) => {
    if (matches.some((m) => m.subject === subject && m.id === String(row._id))) return;
    matches.push({ subject, id: String(row._id), title: row.title ?? "", place, why });
  };

  const jobs: Promise<void>[] = [];

  // Other homes for sale (never the owner's own property: its units may each be for sale).
  if (titleFilter && query.kind !== "broker") {
    jobs.push(
      (async () => {
        const filter: Record<string, unknown> = { status: { $in: OPEN }, ...titleFilter };
        if (query.kind === "sale") {
          filter._id = { $ne: selfId };
          filter.propertyId = { $ne: query.propertyId };
        } else {
          filter.propertyId = { $ne: selfId };
        }
        const rows = (await SaleListing.find(filter)
          .select("title area county")
          .limit(MAX_MATCHES)
          .lean()) as Row[];
        for (const r of rows) {
          if (nameMatches(query.names, r.title) && samePlace(query.place, r.area ?? "")) {
            add("sale", r, `${r.area ?? ""}, ${r.county ?? ""}`, "name");
          }
        }
      })(),
    );
  }
  if (titleFilter && query.kind === "broker" && query.purpose === "sale") {
    jobs.push(
      (async () => {
        const rows = (await SaleListing.find({ status: { $in: OPEN }, ...titleFilter })
          .select("title area county")
          .limit(MAX_MATCHES)
          .lean()) as Row[];
        for (const r of rows) {
          if (nameMatches(query.names, r.title) && samePlace(query.place, r.area ?? "")) {
            add("sale", r, `${r.area ?? ""}, ${r.county ?? ""}`, "name");
          }
        }
      })(),
    );
  }

  // Brokers' own listings.
  jobs.push(
    (async () => {
      const or: Record<string, unknown>[] = titleFilter ? [...titleFilter.$or] : [];
      const address = query.kind === "broker" ? normalizeName(query.address) : "";
      const addressPattern =
        address.length >= 8 ? namePattern(query.kind === "broker" ? query.address : "") : null;
      if (addressPattern) or.push({ "exactLocation.address": addressPattern });
      const phone = query.kind === "broker" ? phoneKey(query.ownerPhone) : "";
      if (phone) or.push({ "ownerContact.phone": new RegExp(`${phone}$`) });
      if (or.length === 0) return;
      const filter: Record<string, unknown> = { status: { $in: OPEN }, $or: or };
      if (query.kind === "broker") {
        filter._id = { $ne: selfId };
        filter.purpose = query.purpose;
      } else if (query.kind === "sale") {
        filter.purpose = "sale";
      }
      const rows = (await BrokerListing.find(filter)
        .select("title area county brokerUserId exactLocation.address ownerContact.phone")
        .limit(MAX_MATCHES * 2)
        .lean()) as (Row & {
        brokerUserId?: string;
        exactLocation?: { address?: string };
        ownerContact?: { phone?: string };
      })[];
      for (const r of rows) {
        const place = `${r.area ?? ""}, ${r.county ?? ""}`;
        const near = samePlace(query.place, r.area ?? "");
        if (nameMatches(query.names, r.title) && near) add("broker", r, place, "name");
        if (address.length >= 8 && normalizeName(r.exactLocation?.address ?? "") === address) {
          add("broker", r, place, "address");
        }
        if (
          phone &&
          query.kind === "broker" &&
          r.brokerUserId !== query.brokerUserId &&
          phoneKey(r.ownerContact?.phone ?? "") === phone &&
          near
        ) {
          add("broker", r, place, "owner_phone");
        }
      }
    })(),
  );

  // Properties on the platform (any owner, published or not).
  if (titleFilter) {
    jobs.push(
      (async () => {
        const filter: Record<string, unknown> = { deletedAt: null, ...titleFilter };
        if (query.kind === "property") filter._id = { $ne: selfId };
        if (query.kind === "sale") filter._id = { $ne: query.propertyId };
        const rows = (await Property.find(filter)
          .select("title location")
          .limit(MAX_MATCHES)
          .lean()) as Row[];
        for (const r of rows) {
          if (nameMatches(query.names, r.title) && samePlace(query.place, r.location ?? "")) {
            add("property", r, r.location ?? "", "name");
          }
        }
      })(),
    );
  }

  await Promise.all(jobs);
  return matches;
}

/**
 * Runs every check (text, name, photos, same home) at once and records the
 * run. Never throws: an error becomes a `check_failed` finding.
 */
export async function runListingCheck(input: ListingCheckInput): Promise<ListingCheckResult> {
  const started = Date.now();
  const reasons: CheckReason[] = [];
  let matches: SameHomeMatch[] = [];
  let photosChecked = 0;
  try {
    await connectToDatabase();
    reasons.push(...textAndNameReasons(input.texts));
    const target = {
      listingId: input.photoKey,
      propertyId: input.photoPropertyKey,
      urls: input.photos,
    };
    const [photos, found] = await Promise.all([
      (async () => {
        const fp = await fingerprintListingPhotos(target);
        const dupes = await flagDuplicatePhotos(target, fp.hashes);
        return { fp, dupes };
      })(),
      findSameHome(input.sameHome, input.id),
    ]);
    photosChecked = photos.fp.hashes.size;
    if (photos.dupes.openPhotos > 0) {
      reasons.push({ code: "duplicate_photo", count: photos.dupes.openPhotos });
    }
    if (photos.fp.repeated > 0) reasons.push({ code: "repeated_photo", count: photos.fp.repeated });
    if (photos.fp.unreadable.length > 0) {
      reasons.push({ code: "photo_unreadable", count: photos.fp.unreadable.length });
    }
    matches = found;
    if (found.length > 0) reasons.push({ code: "same_home" });
  } catch (error) {
    console.error(
      "[listing-check] check failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    reasons.push({ code: "check_failed" });
  }
  if (input.hold) reasons.push({ code: "previously_rejected" });

  const unique = uniqueReasons(reasons);
  const result: ListingCheckResult = { passed: unique.length === 0, reasons: unique, matches };
  try {
    await ListingCheck.create({
      subject: input.subject,
      subjectId: input.id,
      listerId: input.listerId,
      passed: result.passed,
      reasons: unique,
      matches,
      photosChecked,
      durationMs: Date.now() - started,
    });
  } catch (error) {
    // The record is for the admin's reference only; the result stands.
    console.warn(
      "[listing-check] could not record the check:",
      error instanceof Error ? error.message : "unknown error",
    );
  }
  return result;
}

export interface LatestCheck {
  reasons: CheckReason[];
  matches: SameHomeMatch[];
  createdAt: Date | null;
}

/** Latest recorded check per subject id (for the admin's lists). */
export async function latestChecks(
  subject: CheckSubject,
  ids: string[],
): Promise<Map<string, LatestCheck>> {
  const out = new Map<string, LatestCheck>();
  if (ids.length === 0) return out;
  const rows = (await ListingCheck.find({ subject, subjectId: { $in: ids } })
    .sort({ createdAt: -1 })
    .select("subjectId reasons matches createdAt")
    .limit(ids.length * 5)
    .lean()) as {
    subjectId: string;
    reasons?: CheckReason[];
    matches?: SameHomeMatch[];
    createdAt?: Date;
  }[];
  for (const r of rows) {
    if (!out.has(r.subjectId)) {
      out.set(r.subjectId, {
        reasons: r.reasons ?? [],
        matches: r.matches ?? [],
        createdAt: r.createdAt ?? null,
      });
    }
  }
  return out;
}

/**
 * The system admin approved a listing after looking at it: its open
 * duplicate-photo flags are settled with it, so editing and sending it again
 * is not stopped by the same photos.
 */
export async function settlePhotoFlags(photoKey: string, adminId: string): Promise<void> {
  try {
    await ListingFlag.updateMany(
      { listingId: photoKey, status: "open" },
      {
        $set: {
          status: "dismissed",
          resolvedByUserId: adminId,
          resolvedAt: new Date(),
          note: "Approved with the listing",
        },
      },
    );
  } catch (error) {
    console.warn(
      "[listing-check] could not settle photo flags:",
      error instanceof Error ? error.message : "unknown error",
    );
  }
}
