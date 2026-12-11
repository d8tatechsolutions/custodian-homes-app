import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { AllocationError, allocateUnit, vacateUnit } from "@/lib/allocation";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyMoveRequestDecided } from "@/lib/notifications";
import { requirePermission } from "@/lib/permissions";
import { moveRequestDecisionInput } from "@/lib/schemas/move-request";
import { MoveRequest } from "@/models/MoveRequest";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;

  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  await connectToDatabase();
  const moveRequest = await MoveRequest.findById(id);
  if (!moveRequest) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const authError = await requirePermission(request, "move-request:manage", {
    resource: {
      ownerId: moveRequest.ownerId,
      propertyId: moveRequest.propertyId,
      unitId: moveRequest.unitId ? String(moveRequest.unitId) : undefined,
    },
  });
  if (authError) return authError;

  const body = await readJsonBody(request);
  const parsed = moveRequestDecisionInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid decision payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const actor = await authenticateSession(request);
  const previousStatus = moveRequest.status;

  // Apply occupancy/lease effects on the first transition into "approved",
  // before persisting the decision so a failed allocation does not record a
  // decision whose effects never ran.
  if (parsed.data.status === "approved" && previousStatus !== "approved") {
    try {
      if (moveRequest.type === "move-in") {
        if (!moveRequest.tenantId || !moveRequest.unitId) {
          return NextResponse.json(
            { error: "Move-in request is missing a tenant or unit" },
            { status: 422 },
          );
        }
        await allocateUnit({
          tenantId: String(moveRequest.tenantId),
          unitId: String(moveRequest.unitId),
        });
      } else if (moveRequest.type === "move-out") {
        if (moveRequest.tenantId) {
          await vacateUnit({ tenantId: String(moveRequest.tenantId) });
        }
      }
    } catch (error) {
      if (error instanceof AllocationError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }
  }

  moveRequest.status = parsed.data.status;
  moveRequest.decisionNote = parsed.data.decisionNote ?? "";
  moveRequest.decidedById = actor?.userId ?? "";
  moveRequest.decidedAt = new Date();
  await moveRequest.save();

  if (previousStatus !== moveRequest.status) {
    await notifyMoveRequestDecided(moveRequest);
  }

  return NextResponse.json({ data: moveRequest.toObject() });
}
