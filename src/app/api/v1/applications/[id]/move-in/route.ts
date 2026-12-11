import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { cancelMoveIn, MoveInError } from "@/lib/move-in";
import { requirePermission } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { Application } from "@/models/Application";

const cancelInput = z.object({
  action: z.literal("cancel"),
  reason: z.string().trim().min(3, "Give a reason").max(500),
});

/**
 * The owner's side lets an approved applicant go before they paid the move-in
 * invoice (decision TEN-1): the unit is released and the invoice voided.
 */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await connectToDatabase();
  const application = await Application.findById(id).lean();
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const gate = await requirePermission(request, "application:manage", {
    resource: {
      ownerId: application.ownerId,
      propertyId: application.propertyId,
      unitId: application.unitId ? String(application.unitId) : undefined,
    },
  });
  if (gate) return gate;
  const parsed = cancelInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Give a reason" },
      { status: 400 },
    );
  }
  try {
    await cancelMoveIn({ applicationId: id, reason: parsed.data.reason });
  } catch (error) {
    if (error instanceof MoveInError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
  const auth = await authenticateSession(request);
  await writeAuditEvent({
    actor: { userId: auth?.userId ?? "", role: auth?.role ?? "" },
    action: "application.move_in_cancelled",
    entityType: "application",
    entityId: id,
    scope: { propertyId: application.propertyId },
    after: { reason: parsed.data.reason },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: { id, moveIn: "cancelled" } });
}
