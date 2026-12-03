import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit-records";
import { checkListingPhotos } from "@/lib/listing-fingerprint";
import { guardWrite, loadSaleForOwner, requireOwner, saleActor } from "@/lib/sale-access";
import { notifySaleSubmitted } from "@/lib/sale-notify";
import { type SaleListingDoc, saleSubmissionProblems, toOwnerSaleListing } from "@/lib/sales";
import { ListingFlag } from "@/models/ListingFlag";
import { SaleListing } from "@/models/SaleListing";

/**
 * Sends a draft (or a rejected listing after fixes) for system-admin review,
 * after the automatic duplicate-photo check (as for broker listings).
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite(request, 10);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = requireOwner(actor);
  if (denied) return denied;
  const { id } = await context.params;
  const doc = await loadSaleForOwner(actor, id);
  if (doc instanceof NextResponse) return doc;
  if (doc.status !== "draft" && doc.status !== "rejected") {
    return NextResponse.json({ error: "Only a draft can be sent for review" }, { status: 409 });
  }
  const problems = saleSubmissionProblems(doc);
  if (problems.length > 0) {
    return NextResponse.json({ error: problems[0], problems }, { status: 400 });
  }

  // Namespaced so sale listings never collide with rental or broker listings.
  const key = `sl:${id}`;
  await checkListingPhotos({
    listingId: key,
    propertyId: doc.propertyId,
    urls: doc.photos.map((p) => p.url),
  });
  const duplicateFlags = await ListingFlag.countDocuments({ listingId: key, status: "open" });

  const res = await SaleListing.updateOne(
    { _id: id, status: { $in: ["draft", "rejected"] } },
    { $set: { status: "submitted", submittedAt: new Date(), duplicateFlags, reviewNote: "" } },
  );
  if (res.modifiedCount === 0) {
    return NextResponse.json({ error: "Only a draft can be sent for review" }, { status: 409 });
  }
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: "sale_listing.submitted",
    entityType: "sale_listing",
    entityId: id,
    scope: { propertyId: doc.propertyId, unitId: doc.unitId },
  });
  const fresh = (await SaleListing.findById(id).lean()) as SaleListingDoc;
  await notifySaleSubmitted(fresh);
  return NextResponse.json({ data: toOwnerSaleListing(fresh) });
}
