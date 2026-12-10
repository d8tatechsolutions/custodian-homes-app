import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordAudit } from "@/lib/audit-records";
import { pickCurrencyFor } from "@/lib/currency";
import { guardWrite, loadSaleForOwner, requireOwner, saleActor } from "@/lib/sale-access";
import {
  EDITABLE_SALE_STATUSES,
  type SaleListingDoc,
  saleListingFields,
  toOwnerSaleListing,
} from "@/lib/sales";
import { SaleBrokerRequest } from "@/models/SaleBrokerRequest";
import { SaleListing } from "@/models/SaleListing";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Ctx) {
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await context.params;
  const doc = await loadSaleForOwner(actor, id);
  if (doc instanceof NextResponse) return doc;
  return NextResponse.json({ data: toOwnerSaleListing(doc) });
}

/**
 * Edits the details. Editing a listing that is waiting for review, live or
 * lapsed sends it back to draft, so the system admin checks it again.
 */
export async function PATCH(request: NextRequest, context: Ctx) {
  const guard = await guardWrite(request, 20);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = requireOwner(actor);
  if (denied) return denied;
  const { id } = await context.params;
  const doc = await loadSaleForOwner(actor, id);
  if (doc instanceof NextResponse) return doc;
  if (!EDITABLE_SALE_STATUSES.includes(doc.status)) {
    return NextResponse.json({ error: "This listing can no longer be changed" }, { status: 409 });
  }
  const parsed = saleListingFields.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the listing details" },
      { status: 400 },
    );
  }
  const currency = pickCurrencyFor(
    parsed.data.country ?? (doc as { country?: string }).country,
    parsed.data.currency ?? (doc as { currency?: string }).currency,
  );
  if (!currency) {
    return NextResponse.json(
      { error: "Price it in the country's currency or USD." },
      { status: 400 },
    );
  }
  const backToDraft =
    doc.status === "submitted" || doc.status === "approved" || doc.status === "expired";
  const set: Record<string, unknown> = { ...parsed.data, currency };
  if (backToDraft) {
    Object.assign(set, { status: "draft", submittedAt: null, approvedAt: null, expiresAt: null });
  }
  const res = await SaleListing.updateOne(
    { _id: id, status: { $in: [...EDITABLE_SALE_STATUSES] } },
    { $set: set },
  );
  if (res.matchedCount === 0) {
    return NextResponse.json({ error: "This listing can no longer be changed" }, { status: 409 });
  }
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: "sale_listing.edited",
    entityType: "sale_listing",
    entityId: id,
    scope: { propertyId: doc.propertyId, unitId: doc.unitId },
    before: { title: doc.title, price: doc.price, status: doc.status },
    after: { title: parsed.data.title, price: parsed.data.price },
  });
  const fresh = (await SaleListing.findById(id).lean()) as SaleListingDoc;
  return NextResponse.json({ data: toOwnerSaleListing(fresh), backToDraft });
}

/**
 * A draft is deleted; anything else is withdrawn (taken off the Marketplace
 * for good; the home can be listed again later). Open broker requests end.
 */
export async function DELETE(request: NextRequest, context: Ctx) {
  const guard = await guardWrite(request, 20);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = requireOwner(actor);
  if (denied) return denied;
  const { id } = await context.params;
  const doc = await loadSaleForOwner(actor, id);
  if (doc instanceof NextResponse) return doc;
  if (doc.status === "sold" || doc.status === "withdrawn") {
    return NextResponse.json({ error: "This listing is already closed" }, { status: 409 });
  }
  if (doc.status === "draft" && !doc.broker?.userId) {
    await SaleListing.deleteOne({ _id: id, status: "draft" });
  } else {
    await SaleListing.updateOne(
      { _id: id, status: { $nin: ["sold", "withdrawn"] } },
      { $set: { status: "withdrawn", expiresAt: null } },
    );
  }
  await SaleBrokerRequest.updateMany(
    { saleListingId: id, status: { $in: ["pending", "countered"] } },
    {
      $set: {
        status: "rejected",
        decidedAt: new Date(),
        decisionNote: "The owner took the home off the market",
      },
    },
  );
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: doc.status === "draft" ? "sale_listing.deleted" : "sale_listing.withdrawn",
    entityType: "sale_listing",
    entityId: id,
    scope: { propertyId: doc.propertyId, unitId: doc.unitId },
    before: { title: doc.title, status: doc.status },
  });
  return NextResponse.json({ data: { ok: true } });
}
