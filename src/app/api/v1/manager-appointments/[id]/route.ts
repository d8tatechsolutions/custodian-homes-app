import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { appointmentErrorResponse, managementActor } from "@/lib/manager-api";
import {
  acceptAppointment,
  cancelAppointment,
  declineAppointment,
  endAppointment,
} from "@/lib/manager-appointments";
import { rateLimit } from "@/lib/rate-limit";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const AUDIT_ACTION = {
  accept: "manager.accepted",
  decline: "manager.declined",
  cancel: "manager.cancelled",
  end: "manager.ended",
} as const;

const actionInput = z.object({
  action: z.enum(["accept", "decline", "cancel", "end"]),
  reason: z.string().trim().max(500).optional(),
});

/**
 * accept / decline: the appointed manager. cancel: the owner, while it is
 * pending. end: the owner (or the system administrator) once it is running.
 */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const actor = await managementActor(request);
  if (actor instanceof NextResponse) return actor;

  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = actionInput.safeParse(await readJsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: "Choose an action" }, { status: 400 });

  const { action, reason } = parsed.data;
  const ownerScope = actor.role === "system-admin" ? "" : actor.userId;
  try {
    if (action === "accept") await acceptAppointment(id, actor.userId);
    else if (action === "decline") await declineAppointment(id, actor.userId);
    else if (action === "cancel") await cancelAppointment(id, ownerScope);
    else await endAppointment({ id, ownerId: ownerScope, byUserId: actor.userId, reason });
  } catch (error) {
    return appointmentErrorResponse(error, "Could not update the appointment");
  }

  await writeAuditEvent({
    actor: { userId: actor.userId, role: actor.role },
    action: AUDIT_ACTION[action],
    entityType: "manager-appointment",
    entityId: id,
    ...(reason ? { after: { reason } } : {}),
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: { id, action } });
}
