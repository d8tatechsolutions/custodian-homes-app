import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { developmentErrorResponse, firstIssue } from "@/lib/development-api";
import { requestReservation } from "@/lib/developments";
import { rateLimit } from "@/lib/rate-limit";

const reserveInput = z.object({
  unitId: z.string().refine(isValidObjectId, "Choose a home"),
  message: z.string().trim().max(2000).optional(),
});

/** A member asks to reserve a unit; the developer confirms it. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 5 });
  if (limited instanceof NextResponse) return limited;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Sign in to reserve a home" }, { status: 401 });
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = reserveInput.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  try {
    const result = await requestReservation({
      developmentId: id,
      unitId: parsed.data.unitId,
      buyerUserId: auth.userId,
      message: parsed.data.message,
    });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return developmentErrorResponse(error, "Could not send the request");
  }
}
