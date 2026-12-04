import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { publicErrorMessage } from "@/lib/public-error";
import { rateLimit } from "@/lib/rate-limit";
import { decideVerification, VerificationError } from "@/lib/verification-service";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const decisionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), note: z.string().trim().max(500).optional() }),
  z.object({
    action: z.literal("reject"),
    note: z.string().trim().min(3, "Say what is missing or wrong").max(500),
  }),
]);

/** The system administrator approves or rejects an account's documents. */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "system-admin")
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = decisionInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Choose approve or reject" },
      { status: 400 },
    );
  }
  try {
    await decideVerification({
      userId: id,
      reviewerId: auth.userId,
      approve: parsed.data.action === "approve",
      note: parsed.data.note,
    });
  } catch (error) {
    if (error instanceof VerificationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: publicErrorMessage(error, "Could not save the decision", [VerificationError]) },
      { status: 500 },
    );
  }
  await writeAuditEvent({
    actor: { userId: auth.userId, role: auth.role },
    action: parsed.data.action === "approve" ? "verification.approved" : "verification.rejected",
    entityType: "user",
    entityId: id,
    ...(parsed.data.note ? { after: { note: parsed.data.note } } : {}),
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: { id, action: parsed.data.action } });
}
