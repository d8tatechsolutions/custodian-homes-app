import { recordAudit } from "@/lib/audit-records";
import { sendMarketplaceNotice, systemAdminIds } from "@/lib/broker-notify";
import { AUTO_REVIEWER, runListingCheck, settlePhotoFlags } from "@/lib/listing-check";
import type { CheckReason } from "@/lib/listing-check/rules";
import { listerView, propertyCheckInput } from "@/lib/listing-check/subjects";
import { fingerprintListingPhotos } from "@/lib/listing-fingerprint";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

/**
 * Publishing a property on Find a Home (client decision 2026-12-03). Turning
 * on "Published" runs the automatic check: nothing found → on Find a Home at
 * once; anything found → under review until the system admin decides. Editing
 * the name, location, description or photos of a published property checks
 * it again. The system admin's own changes skip the check.
 */

export type ListingCheckStatus = "none" | "passed" | "under_review" | "approved" | "rejected";

/** What the check reads: changing any of these on a published property checks it again. */
const CHECKED_FIELDS = ["title", "location", "description", "images"] as const;

type PropertyLike = {
  _id: unknown;
  ownerId?: string | null;
  title: string;
  location: string;
  description?: string | null;
  images?: string[] | null;
  published?: boolean | null;
  listingCheck?: {
    status?: string | null;
    reasons?: CheckReason[] | null;
    hold?: boolean | null;
    note?: string | null;
  } | null;
};

function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    const x = Array.isArray(a) ? a : [];
    const y = Array.isArray(b) ? b : [];
    return x.length === y.length && x.every((v, i) => String(v).trim() === String(y[i]).trim());
  }
  return String(a ?? "").trim() === String(b ?? "").trim();
}

export function checkedFieldsChanged(before: PropertyLike, update: Record<string, unknown>) {
  return CHECKED_FIELDS.some(
    (field) =>
      field in update && update[field] !== undefined && !same(update[field], before[field]),
  );
}

export type PublishStep =
  /** Save the other changes, then run the check and publish only if it passes. */
  | "check"
  /** The owner turned it off (or withdrew it from review). */
  | "withdraw"
  /** System admin: publish or unpublish directly. */
  | "admin"
  /** Nothing about publishing changes. */
  | "none";

export function publishStep(input: {
  systemAdmin: boolean;
  before: PropertyLike;
  wantsPublished: boolean | undefined;
  fieldsChanged: boolean;
}): PublishStep {
  const { before, wantsPublished, fieldsChanged } = input;
  const published = Boolean(before.published);
  const status = before.listingCheck?.status ?? "none";
  if (input.systemAdmin) {
    return wantsPublished !== undefined && wantsPublished !== published ? "admin" : "none";
  }
  if (wantsPublished === false) {
    return published || status === "under_review" ? "withdraw" : "none";
  }
  if (wantsPublished === true) {
    if (published || status === "under_review") return fieldsChanged ? "check" : "none";
    return "check";
  }
  // Published left out: only edits to a live property matter.
  return published && fieldsChanged ? "check" : "none";
}

/** What the owner's screens show about the check. */
export function listingCheckView(doc: PropertyLike) {
  const status = (doc.listingCheck?.status ?? "none") as ListingCheckStatus;
  return {
    status,
    note: doc.listingCheck?.note ?? "",
    ...listerView(doc.listingCheck?.reasons ?? []),
  };
}

/**
 * Runs the check on the saved property and publishes it if nothing is found.
 * Only the reasons the owner may see are stored on the property; the full
 * result is kept in the ListingCheck record for the system admin.
 */
export async function checkAndPublish(
  property: PropertyLike,
  actor: { userId: string; role: string },
): Promise<{ passed: boolean }> {
  // The homes' own photos are the listing's photos too (client sketch review,
  // 2026-12-11). Past the fingerprint limit they count as unreadable, so a
  // person looks at them: never live unchecked.
  const unitPhotos = await unitPhotosOf(String(property._id));
  const images = [...new Set([...(property.images ?? []), ...unitPhotos])];
  const check = await runListingCheck(propertyCheckInput({ ...property, images }));
  const now = new Date();
  const id = String(property._id);
  const visible = listerView(check.reasons);
  await Property.updateOne(
    { _id: id },
    {
      $set: check.passed
        ? {
            published: true,
            "listingCheck.status": "passed",
            "listingCheck.reasons": [],
            "listingCheck.checkedAt": now,
            "listingCheck.reviewedByUserId": AUTO_REVIEWER,
            "listingCheck.reviewedAt": now,
            "listingCheck.note": "",
            "listingCheck.photosIndexedAt": now,
          }
        : {
            published: false,
            "listingCheck.status": "under_review",
            // Only what the owner may see; the full result is in the ListingCheck record.
            "listingCheck.reasons": visible.reasons,
            "listingCheck.checkedAt": now,
            "listingCheck.note": "",
            "listingCheck.photosIndexedAt": now,
          },
    },
  );
  await recordAudit({
    actor,
    action: check.passed ? "property.check_passed" : "property.check_flagged",
    entityType: "Property",
    entityId: id,
    scope: { propertyId: id },
    after: { reasons: check.reasons.map((r) => r.code), visible: visible.reasons.length },
  });
  if (!check.passed) await notifyPropertyToReview(property);
  return { passed: check.passed };
}

/** The owner turned "Published" off: off Find a Home, and out of the review queue. */
export async function withdrawListing(id: string): Promise<void> {
  await Property.updateOne(
    { _id: id },
    {
      $set: {
        published: false,
        "listingCheck.status": "none",
        "listingCheck.reasons": [],
      },
    },
  );
}

/** The system admin's decision on a property the check sent to a person, or a take-down. */
export async function decideListing(
  id: string,
  decision: "approve" | "reject" | "take_down",
  note: string,
  adminId: string,
): Promise<boolean> {
  const now = new Date();
  const approve = decision === "approve";
  const filter =
    decision === "take_down"
      ? { _id: id, published: true, deletedAt: null }
      : { _id: id, "listingCheck.status": "under_review", deletedAt: null };
  const res = await Property.updateOne(filter, {
    $set: {
      published: approve,
      "listingCheck.status": approve ? "approved" : "rejected",
      "listingCheck.reasons": [],
      "listingCheck.reviewedByUserId": adminId,
      "listingCheck.reviewedAt": now,
      "listingCheck.note": note,
      "listingCheck.hold": !approve,
    },
  });
  if (res.modifiedCount === 0) return false;
  if (approve) await settlePhotoFlags(`p:${id}`, adminId);
  return true;
}

async function notifyPropertyToReview(property: PropertyLike): Promise<void> {
  try {
    for (const adminId of await systemAdminIds()) {
      await sendMarketplaceNotice(adminId, {
        type: "listing:flagged",
        eventId: `property-check:${String(property._id)}:${Date.now()}`,
        title: `Find a Home listing to review: ${property.title}`,
        body: `The automatic check sent "${property.title}" to Custodian Homes. Please review it.`,
        localize: (t) => ({
          title: t("Find a Home listing to review: {title}", { title: property.title }),
          body: t("The automatic check sent {title} to Custodian Homes. Please review it.", {
            title: `"${property.title}"`,
          }),
        }),
        link: "/dashboard/system-admin/marketplace",
        email: false,
      });
    }
  } catch (error) {
    console.warn("[property-publish] notice failed", error instanceof Error ? error.message : "");
  }
}

/** The system admin's decision → the owner (email + in-app). */
export async function notifyPropertyDecision(
  property: { _id: unknown; ownerId?: string | null; title: string },
  decision: "approve" | "reject" | "take_down",
  note: string,
): Promise<void> {
  if (!property.ownerId) return;
  try {
    const quoted = `"${property.title}"`;
    const suffix = note ? `: ${note}.` : ".";
    const english =
      decision === "approve"
        ? {
            title: `On Find a Home: ${property.title}`,
            body: `${quoted} is now on Find a Home.`,
          }
        : decision === "take_down"
          ? {
              title: `Taken off Find a Home: ${property.title}`,
              body: `Custodian Homes took ${quoted} off Find a Home${suffix} You can edit it and publish it again.`,
            }
          : {
              title: `Not published: ${property.title}`,
              body: `${quoted} was not published on Find a Home${suffix} You can edit it and publish it again.`,
            };
    await sendMarketplaceNotice(property.ownerId, {
      type: "property:listing",
      eventId: `property-listing:${String(property._id)}:${decision}:${Date.now()}`,
      ...english,
      localize: (t) =>
        decision === "approve"
          ? {
              title: t("On Find a Home: {title}", { title: property.title }),
              body: t("{title} is now on Find a Home.", { title: quoted }),
            }
          : decision === "take_down"
            ? {
                title: t("Taken off Find a Home: {title}", { title: property.title }),
                body: t(
                  "Custodian Homes took {title} off Find a Home{note} You can edit it and publish it again.",
                  { title: quoted, note: suffix },
                ),
              }
            : {
                title: t("Not published: {title}", { title: property.title }),
                body: t(
                  "{title} was not published on Find a Home{note} You can edit it and publish it again.",
                  { title: quoted, note: suffix },
                ),
              },
      link: "/dashboard/admin/properties",
      cta: "Open my properties",
      email: true,
    });
  } catch (error) {
    console.warn(
      "[property-publish] decision notice failed",
      error instanceof Error ? error.message : "",
    );
  }
}

/**
 * Fingerprints the photos of properties the automatic check has not read (not
 * on Find a Home yet, or there before the check existed), so nobody can
 * publish them first as their own. Indexing only: nothing is flagged or unpublished.
 */
/** Every photo of a property's homes, once each. */
export async function unitPhotosOf(propertyId: string): Promise<string[]> {
  const rows = (await Unit.find({ propertyId, deletedAt: null, "photos.0": { $exists: true } })
    .select("photos")
    .lean()) as { photos?: string[] }[];
  return [...new Set(rows.flatMap((row) => row.photos ?? []))];
}

/**
 * A home's photos changed: a property on Find a Home (or waiting for review) is
 * checked again, like a change to its own photos; otherwise the nightly job
 * fingerprints them. The system admin's own changes skip the check.
 */
export async function unitPhotosChanged(
  propertyId: string,
  actor: { userId: string; role: string },
): Promise<{ passed: boolean } | null> {
  const property = (await Property.findById(propertyId).lean()) as PropertyLike | null;
  if (!property) return null;
  const live = Boolean(property.published) || property.listingCheck?.status === "under_review";
  if (live && actor.role !== "system-admin") return checkAndPublish(property, actor);
  await Property.updateOne({ _id: propertyId }, { $set: { "listingCheck.photosIndexedAt": null } });
  return null;
}

export async function indexPublishedPhotos(budgetMs = 15_000): Promise<{ indexed: number }> {
  const until = Date.now() + budgetMs;
  const rows = (await Property.find({
    deletedAt: null,
    "images.0": { $exists: true },
    "listingCheck.photosIndexedAt": null,
  })
    .select("_id images")
    .limit(300)
    .lean()) as { _id: unknown; images?: string[] }[];
  let indexed = 0;
  // A few properties at a time (each also fetches its photos several at a time).
  for (let i = 0; i < rows.length && Date.now() < until; i += 3) {
    await Promise.all(
      rows.slice(i, i + 3).map(async (row) => {
        const id = String(row._id);
        await fingerprintListingPhotos({
          listingId: `p:${id}`,
          propertyId: id,
          urls: [...new Set([...(row.images ?? []), ...(await unitPhotosOf(id))])],
        });
        await Property.updateOne(
          { _id: id },
          { $set: { "listingCheck.photosIndexedAt": new Date() } },
        );
        indexed += 1;
      }),
    );
  }
  return { indexed };
}
