import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { developmentErrorResponse, ownerAccountActor } from "@/lib/development-api";
import { acceptHandover, declineHandover } from "@/lib/developments";
import { rateLimit } from "@/lib/rate-limit";

const answerInput = z.object({ action: z.enum(["accept", "decline"]) });

/** The offered owner accepts the building (it becomes theirs) or declines. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = answerInput.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: "Choose accept or decline" }, { status: 400 });
  try {
    if (parsed.data.action === "accept") await acceptHandover(id, auth.userId);
    else await declineHandover(id, auth.userId);
  } catch (error) {
    return developmentErrorResponse(error, "Could not answer the handover");
  }
  await writeAuditEvent({
    actor: { userId: auth.userId, role: auth.role },
    action:
      parsed.data.action === "accept"
        ? "development.handover-accepted"
        : "development.handover-declined",
    entityType: "development",
    entityId: id,
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: { id, action: parsed.data.action } });
}
