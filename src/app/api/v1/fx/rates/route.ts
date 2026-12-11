import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { PUBLIC_EDGE_CACHE } from "@/lib/edge-cache";
import { getRates } from "@/lib/fx-rates";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Public exchange rates for every supported currency: `1 USD = rates[code]`.
 * The same for everyone, so the edge may cache it. 503 only when no rate has
 * ever been stored and no source answers.
 */
export async function GET(request: NextRequest) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 60 });
  if (limit instanceof NextResponse) return limit;
  await connectToDatabase();
  const quote = await getRates();
  if (!quote) {
    return NextResponse.json({ error: "Exchange rates unavailable" }, { status: 503 });
  }
  return NextResponse.json({ data: quote }, { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } });
}
