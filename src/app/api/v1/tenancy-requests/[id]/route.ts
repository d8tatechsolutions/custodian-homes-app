import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { reissueSessionFor } from "@/lib/account-role";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { publicErrorMessage } from "@/lib/public-error";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import {
  acceptTenancyRequest,
  declineTenancyRequest,
  TenancyRequestError,
} from "@/lib/tenancy-requests";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const answerSchema = z.object({ action: z.enum(["accept", "decline"]) });

/** The invited member accepts or declines a tenancy invitation. */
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
    if (parsed.data.action === "accept") await acceptTenancyRequest(id, auth.userId);
    else await declineTenancyRequest(id, auth.userId);
  } catch (error) {
    if (error instanceof TenancyRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      {
        error: publicErrorMessage(error, "Could not answer the invitation", [TenancyRequestError]),
      },
      { status: 500 },
    );
  }

  // Best-effort: the answer is saved, so a failed audit write must not turn it into an error.
  await writeAuditEvent({
    actor: { userId: auth.userId, role: auth.role },
    action:
      parsed.data.action === "accept" ? "tenancy.request-accepted" : "tenancy.request-declined",
    entityType: "tenancy-request",
    entityId: id,
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);

  const response = NextResponse.json({
    data: { id, status: parsed.data.action === "accept" ? "accepted" : "declined" },
  });
  return parsed.data.action === "accept"
    ? reissueSessionFor(request, response, auth.userId)
    : response;
}
