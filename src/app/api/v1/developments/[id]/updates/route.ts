import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { developmentErrorResponse, firstIssue, ownerAccountActor } from "@/lib/development-api";
import { addProgressUpdate } from "@/lib/developments";
import { rateLimit } from "@/lib/rate-limit";

const updateInput = z.object({
  title: z.string().trim().min(3, "Give the update a title").max(150),
  body: z.string().trim().max(5000).optional(),
  photos: z.array(z.string().trim().max(500)).max(10).optional(),
});

/** A progress update, sent to everyone who reserved or bought in the project. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = updateInput.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  try {
    const result = await addProgressUpdate({
      developmentId: id,
      developerId: auth.userId,
      ...parsed.data,
    });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return developmentErrorResponse(error, "Could not post the update");
  }
}
