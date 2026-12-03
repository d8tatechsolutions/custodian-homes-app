import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import {
  developmentErrorResponse,
  developmentFields,
  firstIssue,
  ownerAccountActor,
} from "@/lib/development-api";
import { publishDevelopment, setDevelopmentStatus, updateDevelopment } from "@/lib/developments";
import { rateLimit } from "@/lib/rate-limit";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const updateInput = z.object({ ...developmentFields, name: developmentFields.name.optional() });

export async function PATCH(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = updateInput.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  try {
    await updateDevelopment(id, auth.userId, parsed.data);
    return NextResponse.json({ data: { id } });
  } catch (error) {
    return developmentErrorResponse(error, "Could not save the project");
  }
}

const actionInput = z.object({ action: z.enum(["publish", "unpublish", "complete"]) });

/** publish: on the Marketplace (verified developer, checked words). unpublish / complete. */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = actionInput.safeParse(await readJsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: "Choose an action" }, { status: 400 });
  try {
    if (parsed.data.action === "publish") await publishDevelopment(id, auth.userId);
    else
      await setDevelopmentStatus(
        id,
        auth.userId,
        parsed.data.action === "complete" ? "completed" : "draft",
      );
  } catch (error) {
    return developmentErrorResponse(error, "Could not update the project");
  }
  await writeAuditEvent({
    actor: { userId: auth.userId, role: auth.role },
    action: `development.${parsed.data.action}`,
    entityType: "development",
    entityId: id,
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: { id, action: parsed.data.action } });
}
