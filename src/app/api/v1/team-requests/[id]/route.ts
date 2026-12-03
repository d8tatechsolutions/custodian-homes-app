import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { reissueSessionFor } from "@/lib/account-role";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { publicErrorMessage } from "@/lib/public-error";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import {
  acceptTeamRequest,
  cancelTeamRequest,
  declineTeamRequest,
  getTeamOwnerId,
  TeamRequestError,
} from "@/lib/team-membership";
import { TeamMembership } from "@/models/TeamMembership";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const answerSchema = z.object({ action: z.enum(["accept", "decline"]) });

function errorResponse(error: unknown, fallback: string) {
  if (error instanceof TeamRequestError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return NextResponse.json(
    { error: publicErrorMessage(error, fallback, [TeamRequestError]) },
    { status: 500 },
  );
}

function audit(
  request: NextRequest,
  actor: { userId: string; role: string },
  action: string,
  id: string,
) {
  // Best-effort: the answer is already saved, so a failed audit write must not turn it into an error.
  return writeAuditEvent({
    actor,
    action,
    entityType: "team-membership",
    entityId: id,
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
}

/** The invited person accepts or declines. */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;
  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const parsed = answerSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose accept or decline" }, { status: 400 });
  }

  try {
    if (parsed.data.action === "accept") {
      await acceptTeamRequest(id, auth.userId);
    } else {
      await declineTeamRequest(id, auth.userId);
    }
  } catch (error) {
    return errorResponse(error, "Could not answer the request");
  }
  await audit(
    request,
    { userId: auth.userId, role: auth.role },
    parsed.data.action === "accept" ? "team.request-accepted" : "team.request-declined",
    id,
  );
  const response = NextResponse.json({
    data: { id, status: parsed.data.action === "accept" ? "active" : "declined" },
  });
  // A member who accepted now has a team role: carry it into the session.
  return parsed.data.action === "accept" && auth.role === "member"
    ? reissueSessionFor(request, response, auth.userId)
    : response;
}

/** The owner's side withdraws a request that is still open. */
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
  const row = await TeamMembership.findOne({ _id: id, status: "pending" })
    .select("ownerId role")
    .lean<{ ownerId: string; role: string } | null>();
  if (!row) return NextResponse.json({ error: "This request is no longer open." }, { status: 404 });

  let allowed = false;
  if (auth.role === "system-admin") allowed = true;
  else if (auth.role === "admin") allowed = row.ownerId === auth.userId;
  else if (auth.role === "custodian") {
    allowed = row.role === "caretaker" && (await getTeamOwnerId(auth.userId)) === row.ownerId;
  }
  if (!allowed) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    await cancelTeamRequest(id, row.ownerId);
  } catch (error) {
    return errorResponse(error, "Could not cancel the request");
  }
  await audit(request, { userId: auth.userId, role: auth.role }, "team.request-cancelled", id);
  return NextResponse.json({ data: { id, status: "cancelled" } });
}
