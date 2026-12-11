import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { nairobiToday } from "@/lib/maintenance/dates";
import { managementActor } from "@/lib/manager-api";
import { managerStatements } from "@/lib/owner-reports";
import { PERIOD } from "@/lib/owner-statements";

/** One month of every property the signed-in manager runs, all owners together. */
export async function GET(request: NextRequest) {
  const actor = await managementActor(request);
  if (actor instanceof NextResponse) return actor;
  const period = request.nextUrl.searchParams.get("period") || nairobiToday().slice(0, 7);
  if (!PERIOD.test(period)) return NextResponse.json({ error: "Invalid month" }, { status: 400 });
  return NextResponse.json(
    { data: await managerStatements(actor.userId, period) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
