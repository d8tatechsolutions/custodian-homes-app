import { NextResponse } from "next/server";
import { PUBLIC_EDGE_CACHE } from "@/lib/edge-cache";
import { getReleaseFlags } from "@/lib/feature-flags";

/**
 * Release flags for the UI. Public and non-sensitive (on/off only); every
 * server route still enforces its own flag, so this only controls what is shown.
 * The same for every viewer and changed only by a new deployment (which clears
 * the edge cache), so the edge may serve it: every page load asks for it.
 */
export async function GET() {
  return NextResponse.json(
    { data: getReleaseFlags() },
    { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } },
  );
}
