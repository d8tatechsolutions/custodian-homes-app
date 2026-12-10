import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { publicErrorMessage } from "@/lib/public-error";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { endTeamPlace } from "@/lib/team-leave";
import { getTeamOwnerIds, TeamRequestError } from "@/lib/team-membership";

/**
 * A caretaker, agent or custodian leaves the team they are on. An agent on
 * several teams names the one to leave (`{ ownerId }`); the others stay.
 */
export async function POST(request: NextRequest) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limit instanceof NextResponse) return limit;
  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "caretaker" && auth.role !== "custodian") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const owners = await getTeamOwnerIds(auth.userId);
  if (owners.length === 0) {
    return NextResponse.json({ error: "You're not on a team." }, { status: 404 });
  }
  const body = (await readJsonBody(request).catch(() => null)) as { ownerId?: unknown } | null;
  const requested = typeof body?.ownerId === "string" ? body.ownerId : "";
  if (requested && (!isValidObjectId(requested) || !owners.includes(requested))) {
    return NextResponse.json({ error: "You're not on that team." }, { status: 404 });
  }
  if (!requested && owners.length > 1) {
    return NextResponse.json({ error: "Choose which team to leave." }, { status: 400 });
  }
  const ownerId = requested || (owners[0] as string);

  try {
    const result = await endTeamPlace({
      ownerId,
      memberUserId: auth.userId,
      byUserId: auth.userId,
      reason: "left",
    });
    await writeAuditEvent({
      actor: { userId: auth.userId, role: auth.role },
      action: "team.left",
      entityType: "user",
      entityId: auth.userId,
      after: { ownerId, ...result },
      request: {
        ip: request.headers.get("x-forwarded-for"),
        userAgent: request.headers.get("user-agent"),
      },
    }).catch(() => undefined);
    return NextResponse.json({ data: result });
  } catch (error) {
    if (error instanceof TeamRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: publicErrorMessage(error, "Could not leave the team", [TeamRequestError]) },
      { status: 500 },
    );
  }
}
