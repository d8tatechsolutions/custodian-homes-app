import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { publicErrorMessage } from "@/lib/public-error";
import { rateLimit } from "@/lib/rate-limit";
import {
  canManageVisit,
  notifyBrokerOfVisit,
  notifyVisitCancelled,
  reserveUnitForVisit,
  VisitError,
} from "@/lib/visit-service";
import { User } from "@/models/User";
import { Visit } from "@/models/Visit";

const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), reason: z.string().trim().max(300).optional() }),
  z.object({
    action: z.literal("complete"),
    outcome: z.enum(["successful", "not-interested", "no-show"]),
    /** Successful visits: take the unit off the market for this tenant. */
    reserve: z.boolean().optional(),
  }),
]);

/**
 * PATCH /api/v1/visits/:id
 * - cancel: the tenant, or whoever hosts/manages the property (staff give a reason);
 * - complete: the host or the property's staff record the outcome, and a
 *   successful visit can reserve the unit for the tenant (7 days).
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await context.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Visit not found" }, { status: 404 });
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  await connectToDatabase();
  const user = (await User.findById(auth.userId).select("_id role").lean()) as {
    _id: unknown;
    role: string;
  } | null;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const visit = (await Visit.findById(id).lean()) as {
    _id: unknown;
    propertyId: string;
    unitId: string;
    tenantUserId: string;
    hostUserId: string;
    startsAt: Date;
    status: string;
  } | null;
  if (!visit) return NextResponse.json({ error: "Visit not found" }, { status: 404 });

  const isTenant = visit.tenantUserId === auth.userId;
  const isStaff = !isTenant && (await canManageVisit(user, visit));
  if (!isTenant && !isStaff)
    return NextResponse.json({ error: "Visit not found" }, { status: 404 });
  if (visit.status !== "booked") {
    return NextResponse.json({ error: "This visit is already closed" }, { status: 409 });
  }

  try {
    if (parsed.data.action === "cancel") {
      const reason = parsed.data.reason ?? "";
      if (isStaff && !reason) {
        return NextResponse.json({ error: "Give the tenant a short reason" }, { status: 400 });
      }
      const res = await Visit.updateOne(
        { _id: visit._id, status: "booked" },
        { $set: { status: "cancelled", cancelledById: auth.userId, cancelReason: reason } },
      );
      if (!res.modifiedCount)
        return NextResponse.json({ error: "This visit is already closed" }, { status: 409 });
      await notifyVisitCancelled(visit, auth.userId, reason);
      return NextResponse.json({ data: { id, status: "cancelled" } });
    }

    // Recording the outcome is for the host side only, once the visit has started.
    if (!isStaff) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (new Date(visit.startsAt).getTime() > Date.now()) {
      return NextResponse.json({ error: "Record the outcome after the visit" }, { status: 409 });
    }
    const { outcome, reserve } = parsed.data;
    // Hold the unit first: if it can't be held, the visit stays open to retry.
    let reservedUntil: Date | null = null;
    if (outcome === "successful" && reserve && visit.unitId) {
      reservedUntil = await reserveUnitForVisit(visit, auth.userId);
    }
    const res = await Visit.updateOne(
      { _id: visit._id, status: "booked" },
      { $set: { status: "completed", outcome, completedAt: new Date() } },
    );
    if (!res.modifiedCount)
      return NextResponse.json({ error: "This visit is already closed" }, { status: 409 });
    await notifyBrokerOfVisit(visit, { kind: "completed", outcome, reservedUntil });
    return NextResponse.json({ data: { id, status: "completed", outcome, reservedUntil } });
  } catch (error) {
    if (error instanceof VisitError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: publicErrorMessage(error, "Could not update the visit") },
      { status: 500 },
    );
  }
}
