import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { PUBLIC_EDGE_CACHE } from "@/lib/edge-cache";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { brokerNamesFor } from "@/lib/sale-public";
import { isSaleLive, type SaleListingDoc, toPublicSaleListing } from "@/lib/sales";
import { SaleListing } from "@/models/SaleListing";

/** One owner's home for sale (404 unless approved and unexpired). */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isBrokerBidsEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 60 });
  if (limit instanceof NextResponse) return limit;
  const { id } = await context.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await connectToDatabase();
  const doc = (await SaleListing.findById(id).lean()) as SaleListingDoc | null;
  if (!doc || !isSaleLive(doc)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const names = await brokerNamesFor([doc.broker?.userId ?? ""]);
  return NextResponse.json(
    { data: toPublicSaleListing(doc, { brokerName: names.get(doc.broker?.userId ?? "") ?? "" }) },
    { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } },
  );
}
