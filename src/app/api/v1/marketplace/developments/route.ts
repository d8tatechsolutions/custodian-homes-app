import { NextResponse } from "next/server";
import { publicDevelopments } from "@/lib/development-views";
import { PUBLIC_EDGE_CACHE } from "@/lib/edge-cache";

/** New developments on the Marketplace (public; the same for everyone). */
export async function GET() {
  return NextResponse.json(
    { data: await publicDevelopments() },
    { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } },
  );
}
