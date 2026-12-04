import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { isHomeSeeker } from "@/lib/roles";
import { loadTarget, slotsFor, VisitError } from "@/lib/visit-service";
import { bookableDates } from "@/lib/visits";

/**
 * GET /api/v1/visits/slots?propertyId=…&unitId=…[&date=YYYY-MM-DD] — for a
 * signed-in tenant: the days visits can be booked and, for a day, its 30-minute
 * slots marked free or taken (unit, the tenant's own visits and every possible
 * host are checked, so a free slot can really be booked).
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Sign in to book a visit" }, { status: 401 });
  if (!isHomeSeeker(auth.role)) {
    return NextResponse.json(
      { error: "Only member and tenant accounts can book visits" },
      { status: 403 },
    );
  }
  const params = request.nextUrl.searchParams;
  const propertyId = params.get("propertyId") ?? "";
  const unitId = params.get("unitId") ?? "";
  const date = params.get("date") ?? "";
  if (!isValidObjectId(propertyId) || (unitId && !isValidObjectId(unitId))) {
    return NextResponse.json({ error: "Invalid property or unit" }, { status: 400 });
  }
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }
  await connectToDatabase();
  try {
    const target = await loadTarget(propertyId, unitId || null);
    const dates = bookableDates(target.hours);
    const slots = date ? await slotsFor(target, auth.userId, date) : [];
    return NextResponse.json(
      { data: { dates, slots, hours: target.hours } },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (error instanceof VisitError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
