import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordAudit } from "@/lib/audit-records";
import { currencyOf } from "@/lib/currency";
import { guardWrite, loadSaleForOwner, requireOwner, saleActor } from "@/lib/sale-access";
import { notifySaleCommission } from "@/lib/sale-notify";
import { type SaleListingDoc, saleCommissionAmount, toOwnerSaleListing } from "@/lib/sales";
import { SaleBrokerRequest } from "@/models/SaleBrokerRequest";
import { SaleCommission } from "@/models/SaleCommission";
import { SaleListing } from "@/models/SaleListing";

const input = z.object({
  finalPrice: z.coerce
    .number()
    .finite()
    .int()
    .min(1, "Enter the final sale price")
    .max(100_000_000_000),
  /** Did the broker's client buy it? Ignored when there is no broker. */
  viaBroker: z.boolean(),
});

/**
 * The owner marks the home sold (the sale itself happens off the platform).
 * If the broker's client bought it, the commission is recorded as owed:
 * rate × final price (client decision 2026-12-02). The rental side is not touched.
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
    return NextResponse.json(
      { error: "Only a home on the Marketplace can be marked sold" },
      { status: 409 },
    );
  }
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the sale details" },
      { status: 400 },
    );
  }
  const brokerUserId = doc.broker?.userId ?? "";
  const rateBps = doc.broker?.rateBps ?? 0;
  const viaBroker = Boolean(brokerUserId) && parsed.data.viaBroker;

  const now = new Date();
  const res = await SaleListing.updateOne(
    { _id: id, status: { $in: ["approved", "expired"] } },
    {
      $set: {
        status: "sold",
        expiresAt: null,
        sold: {
          at: now,
          finalPrice: parsed.data.finalPrice,
          viaBroker,
          brokerUserId: viaBroker ? brokerUserId : "",
        },
      },
    },
  );
  if (res.modifiedCount === 0) {
    return NextResponse.json(
      { error: "Only a home on the Marketplace can be marked sold" },
      { status: 409 },
    );
  }
  await SaleBrokerRequest.updateMany(
    { saleListingId: id, status: { $in: ["pending", "countered"] } },
    { $set: { status: "rejected", decidedAt: now, decisionNote: "The home was sold" } },
  );

  let commissionId = "";
  if (viaBroker && rateBps > 0) {
    // In the listing's currency (client decision 2026-12-11).
    const currency = currencyOf((doc as { currency?: string }).currency);
    const amount = saleCommissionAmount(parsed.data.finalPrice, rateBps, currency);
    const commission = await SaleCommission.create({
      saleListingId: id,
      ownerId: doc.ownerId,
      brokerUserId,
      propertyId: doc.propertyId,
      unitId: doc.unitId,
      title: doc.title,
      finalPrice: parsed.data.finalPrice,
      rateBps,
      amount,
      currency,
    });
    commissionId = String(commission._id);
    await recordAudit({
      actor: { userId: actor.userId, role: actor.role },
      action: "sale_commission.created",
      entityType: "sale_commission",
      entityId: commissionId,
      scope: { propertyId: doc.propertyId, unitId: doc.unitId },
      after: { finalPrice: parsed.data.finalPrice, rateBps, amount },
    });
    await notifySaleCommission({
      event: "owed",
      commissionId,
      ownerId: doc.ownerId,
      brokerUserId,
      title: doc.title,
      amount,
      currency,
    });
  }
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: "sale_listing.sold",
    entityType: "sale_listing",
    entityId: id,
    scope: { propertyId: doc.propertyId, unitId: doc.unitId },
    after: { finalPrice: parsed.data.finalPrice, viaBroker },
  });
  const fresh = (await SaleListing.findById(id).lean()) as SaleListingDoc;
  return NextResponse.json({ data: toOwnerSaleListing(fresh), commissionId });
}
