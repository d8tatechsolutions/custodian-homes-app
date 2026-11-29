import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { publicErrorMessage } from "@/lib/public-error";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { endTeamPlace } from "@/lib/team-leave";
import { getTeamOwnerId, TeamRequestError } from "@/lib/team-membership";
import { User } from "@/models/User";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Removes a caretaker, agent or custodian from a team. Owners remove anyone on
 * their own team; custodians with "assign privileges" remove caretakers on
 * their owner's team; platform admins pass `?ownerId=`. The person's account
 * stays active.
 */
export async function DELETE(request: NextRequest, ctx: RouteContext) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;
  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await connectToDatabase();
  const target = await User.findById(id).select("role").lean<{ role?: string } | null>();
  if (!target || (target.role !== "caretaker" && target.role !== "custodian")) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let ownerId = "";
  if (auth.role === "admin") {
    ownerId = auth.userId;
  } else if (auth.role === "custodian") {
    const actor = await User.findById(auth.userId)
      .select("privileges")
      .lean<{ privileges?: string[] } | null>();
    if (target.role !== "caretaker" || !(actor?.privileges ?? []).includes("assign_privileges")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    ownerId = await getTeamOwnerId(auth.userId);
  } else if (auth.role === "system-admin") {
    const param = request.nextUrl.searchParams.get("ownerId") ?? "";
    ownerId = isValidObjectId(param) ? param : await getTeamOwnerId(id);
  } else {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!ownerId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    const result = await endTeamPlace({
      ownerId,
      memberUserId: id,
      byUserId: auth.userId,
      reason: "removed",
    });
    await writeAuditEvent({
      actor: { userId: auth.userId, role: auth.role },
      action: "team.member-removed",
      entityType: "user",
      entityId: id,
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
      { error: publicErrorMessage(error, "Could not remove the team member", [TeamRequestError]) },
      { status: 500 },
    );
  }
}
