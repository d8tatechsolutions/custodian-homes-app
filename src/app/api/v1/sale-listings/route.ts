import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordAudit } from "@/lib/audit-records";
import { pickCurrencyFor } from "@/lib/currency";
import { homeCountryCode } from "@/lib/home-countries";
import { guardWrite, loadOwnedHome, requireOwner, saleActor } from "@/lib/sale-access";
import { brokerDisplayName } from "@/lib/sale-requests";
import { type SaleListingDoc, saleListingCreate, toOwnerSaleListing } from "@/lib/sales";
import { Property } from "@/models/Property";
import { SaleListing } from "@/models/SaleListing";
import { Unit } from "@/models/Unit";

/** The owner's homes for sale, newest first, with the property / unit names. */
export async function GET(request: NextRequest) {
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = requireOwner(actor);
  if (denied) return denied;
  const rows = (await SaleListing.find({ ownerId: actor.userId })
    .sort({ updatedAt: -1 })
    .limit(200)
    .lean()) as SaleListingDoc[];
  const [properties, units] = await Promise.all([
    Property.find({ _id: { $in: [...new Set(rows.map((r) => r.propertyId))] } })
      .select("title")
      .lean() as Promise<{ _id: unknown; title?: string }[]>,
    Unit.find({ _id: { $in: rows.map((r) => r.unitId).filter(Boolean) } })
      .select("name")
      .lean() as Promise<{ _id: unknown; name?: string }[]>,
  ]);
  const propertyTitle = new Map(properties.map((p) => [String(p._id), p.title ?? ""]));
  const brokerIds = [...new Set(rows.map((r) => r.broker?.userId ?? "").filter(Boolean))];
  const brokerName = new Map(
    await Promise.all(brokerIds.map(async (id) => [id, await brokerDisplayName(id)] as const)),
  );
  const unitName = new Map(units.map((u) => [String(u._id), u.name ?? ""]));
  return NextResponse.json({
    data: rows.map((r) => ({
      ...toOwnerSaleListing(r),
      propertyTitle: propertyTitle.get(r.propertyId) ?? "",
      unitName: r.unitId ? (unitName.get(r.unitId) ?? "") : "",
      brokerName: r.broker?.userId ? (brokerName.get(r.broker.userId) ?? "") : "",
    })),
  });
}

/** Creates a draft for a property (whole) or one unit the owner owns. */
export async function POST(request: NextRequest) {
  const guard = await guardWrite(request, 10);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = requireOwner(actor);
  if (denied) return denied;

  const parsed = saleListingCreate.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the listing details" },
      { status: 400 },
    );
  }
  const { propertyId, unitId, ...fields } = parsed.data;
  const home = await loadOwnedHome(actor.userId, propertyId, unitId);
  if (home instanceof NextResponse) return home;

  const open = await SaleListing.exists({
    propertyId,
    unitId,
    status: { $in: ["draft", "submitted", "approved", "rejected", "expired"] },
  });
  if (open) {
    return NextResponse.json(
      { error: "This home already has a sale listing. Open it from Homes for sale." },
      { status: 409 },
    );
  }

  const currency = pickCurrencyFor(home.property.country, fields.currency);
  if (!currency) {
    return NextResponse.json(
      { error: "Price it in the country's currency or USD." },
      { status: 400 },
    );
  }
  let doc: { _id: unknown; toObject: () => unknown };
  try {
    // A home for sale is in the country of its property.
    doc = await SaleListing.create({
      ...fields,
      currency,
      country: homeCountryCode(home.property.country),
      propertyId,
      unitId,
      ownerId: actor.userId,
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return NextResponse.json(
        { error: "This home already has a sale listing. Open it from Homes for sale." },
        { status: 409 },
      );
    }
    throw error;
  }
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: "sale_listing.created",
    entityType: "sale_listing",
    entityId: String(doc._id),
    scope: { propertyId, unitId },
    after: { title: fields.title, price: fields.price },
  });
  return NextResponse.json(
    { data: toOwnerSaleListing(doc.toObject() as SaleListingDoc) },
    { status: 201 },
  );
}
