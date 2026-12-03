import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { staffPropertyIds } from "@/lib/visit-service";
import { isValidVisitHours, visitHoursOf } from "@/lib/visits";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

async function staffFor(request: NextRequest, propertyId: string) {
  const auth = await authenticateSession(request);
  if (!auth) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  await connectToDatabase();
  const user = (await User.findById(auth.userId).select("_id role").lean()) as {
    _id: unknown;
    role: string;
  } | null;
  if (!user || !["admin", "custodian", "caretaker", "system-admin"].includes(user.role)) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  const scope = await staffPropertyIds(user);
  if (scope !== "all" && !scope.includes(propertyId)) {
    return { error: NextResponse.json({ error: "Property not found" }, { status: 404 }) };
  }
  return { user };
}

/** GET/PUT /api/v1/properties/:id/visit-hours — the property's weekly visiting hours (staff). */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isValidObjectId(id))
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  const who = await staffFor(request, id);
  if (who.error) return who.error;
  const property = (await Property.findById(id).select("visitHours").lean()) as {
    visitHours?: unknown;
  } | null;
  if (!property) return NextResponse.json({ error: "Property not found" }, { status: 404 });
  return NextResponse.json({ data: visitHoursOf(property.visitHours) });
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await context.params;
  if (!isValidObjectId(id))
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  const who = await staffFor(request, id);
  if (who.error) return who.error;
  const body = await readJsonBody(request);
  if (!isValidVisitHours(body)) {
    return NextResponse.json(
      {
        error:
          "Choose the days, and times on the hour or half hour, closing at least 30 minutes after opening",
      },
      { status: 400 },
    );
  }
  const hours = visitHoursOf(body);
  await Property.updateOne({ _id: id }, { $set: { visitHours: hours } });
  return NextResponse.json({ data: hours });
}
