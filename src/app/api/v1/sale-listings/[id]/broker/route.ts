import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit-records";
import { guardWrite, loadSaleForOwner, requireOwner, saleActor } from "@/lib/sale-access";
import { notifySaleRequestEvent } from "@/lib/sale-notify";
import { type SaleListingDoc, toOwnerSaleListing } from "@/lib/sales";
import { SaleListing } from "@/models/SaleListing";

/**
 * The owner ends the broker's role on a home that isn't sold yet. Their share
 * link stops crediting them; buyers they already sent stay credited on the
 * enquiries. Another broker may then ask.
 */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite(request, 10);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = requireOwner(actor);
  if (denied) return denied;
  const { id } = await context.params;
  const doc = await loadSaleForOwner(actor, id);
  if (doc instanceof NextResponse) return doc;
  if (!doc.broker?.userId) {
    return NextResponse.json({ error: "No broker is selling this home" }, { status: 409 });
  }
  if (doc.status === "sold") {
    return NextResponse.json({ error: "This home is already sold" }, { status: 409 });
  }
  const previous = doc.broker;
  await SaleListing.updateOne(
    { _id: id, "broker.userId": previous.userId, status: { $ne: "sold" } },
    {
      $set: {
        broker: { userId: "", rateBps: 0, shareCode: "", requestId: "", approvedAt: null },
      },
    },
  );
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: "sale_listing.broker_ended",
    entityType: "sale_listing",
    entityId: id,
    scope: { propertyId: doc.propertyId, unitId: doc.unitId },
    before: { brokerUserId: previous.userId, rateBps: previous.rateBps },
  });
  await notifySaleRequestEvent({
    event: "ended",
    requestId: previous.requestId || id,
    ownerId: doc.ownerId,
    brokerUserId: previous.userId ?? "",
    brokerName: "",
    title: doc.title,
    rateBps: previous.rateBps ?? 0,
  });
  const fresh = (await SaleListing.findById(id).lean()) as SaleListingDoc;
  return NextResponse.json({ data: toOwnerSaleListing(fresh) });
}
