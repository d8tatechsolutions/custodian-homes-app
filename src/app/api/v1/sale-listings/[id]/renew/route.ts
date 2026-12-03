import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit-records";
import { guardWrite, loadSaleForOwner, requireOwner, saleActor } from "@/lib/sale-access";
import { type SaleListingDoc, saleExpiryFromNow, toOwnerSaleListing } from "@/lib/sales";
import { SaleListing } from "@/models/SaleListing";

/**
 * Another 60 days for an approved (or lapsed) listing. No new review: nothing
 * changed, and any edit sends it back for review anyway.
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
  if (doc.status !== "approved" && doc.status !== "expired") {
    return NextResponse.json({ error: "Only an approved listing can be renewed" }, { status: 409 });
  }
  await SaleListing.updateOne(
    { _id: id, status: { $in: ["approved", "expired"] } },
    { $set: { status: "approved", expiresAt: saleExpiryFromNow() }, $inc: { renewals: 1 } },
  );
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: "sale_listing.renewed",
    entityType: "sale_listing",
    entityId: id,
    scope: { propertyId: doc.propertyId, unitId: doc.unitId },
  });
  const fresh = (await SaleListing.findById(id).lean()) as SaleListingDoc;
  return NextResponse.json({ data: toOwnerSaleListing(fresh) });
}
