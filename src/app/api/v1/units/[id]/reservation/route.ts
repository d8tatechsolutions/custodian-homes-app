import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { staffPropertyIds } from "@/lib/visit-service";
import { RESERVATION_DAYS } from "@/lib/visits";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

const input = z.object({ action: z.enum(["release", "extend"]) });

/**
 * POST /api/v1/units/:id/reservation — the property's staff release a reserved
 * unit back to the market, or extend the hold by another 7 days.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await context.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Unit not found" }, { status: 404 });
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  await connectToDatabase();
  const user = (await User.findById(auth.userId).select("_id role").lean()) as {
    _id: unknown;
    role: string;
  } | null;
  if (!user || !["admin", "custodian", "caretaker", "system-admin"].includes(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const unit = (await Unit.findOne({ _id: id, deletedAt: null })
    .select("propertyId reservedUntil")
    .lean()) as {
    propertyId: string;
    reservedUntil?: Date | null;
  } | null;
  if (!unit) return NextResponse.json({ error: "Unit not found" }, { status: 404 });
  const scope = await staffPropertyIds(user);
  if (scope !== "all" && !scope.includes(unit.propertyId)) {
    return NextResponse.json({ error: "Unit not found" }, { status: 404 });
  }

  if (parsed.data.action === "release") {
    await Unit.updateOne(
      { _id: id },
      { $set: { reservedForUserId: "", reservedUntil: null, reservedVisitId: "" } },
    );
    return NextResponse.json({ data: { id, reservedUntil: null } });
  }
  if (!unit.reservedUntil || new Date(unit.reservedUntil) <= new Date()) {
    return NextResponse.json({ error: "This unit is not reserved" }, { status: 409 });
  }
  const until = new Date(new Date(unit.reservedUntil).getTime() + RESERVATION_DAYS * 86_400_000);
  await Unit.updateOne({ _id: id }, { $set: { reservedUntil: until } });
  return NextResponse.json({ data: { id, reservedUntil: until } });
}
