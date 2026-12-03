import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requireVerifiedBroker, saleActor } from "@/lib/sale-access";
import { type SaleListingDoc, toBrokerSaleListing } from "@/lib/sales";
import { SaleListing } from "@/models/SaleListing";

/**
 * For a verified broker: owners' homes for sale they could ask to sell
 * (live, no broker yet), plus the ones they are already the broker for.
 */
export async function GET(request: NextRequest) {
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = await requireVerifiedBroker(actor);
  if (denied) return denied;
  const now = new Date();
  const rows = (await SaleListing.find({
    $or: [
      { status: "approved", expiresAt: { $gt: now }, "broker.userId": "" },
      {
        "broker.userId": actor.userId,
        status: { $in: ["approved", "expired", "draft", "submitted", "sold"] },
      },
    ],
  })
    .sort({ approvedAt: -1 })
    .limit(200)
    .lean()) as SaleListingDoc[];
  return NextResponse.json({ data: rows.map((r) => toBrokerSaleListing(r, actor.userId)) });
}
