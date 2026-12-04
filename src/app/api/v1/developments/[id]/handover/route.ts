import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { developmentErrorResponse, firstIssue, ownerAccountActor } from "@/lib/development-api";
import { offerHandover } from "@/lib/developments";
import { rateLimit } from "@/lib/rate-limit";
import { resolveUserByContact } from "@/lib/user-identity";

const handoverInput = z
  .object({
    email: z.string().trim().max(320).optional(),
    phone: z.string().trim().max(32).optional(),
  })
  .refine((v) => Boolean(v.email || v.phone), "Enter the new owner's email or phone");

/** Offers the building to an owner account; it moves when they accept. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 5 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = handoverInput.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  const identity = await resolveUserByContact(parsed.data);
  if (!identity.ok || !identity.user) {
    return NextResponse.json(
      { error: "No owner account was found for that contact." },
      { status: 404 },
    );
  }
  try {
    await offerHandover({
      developmentId: id,
      developerId: auth.userId,
      newOwnerId: String(identity.user._id ?? identity.user.id ?? ""),
    });
    return NextResponse.json({ data: { id } });
  } catch (error) {
    return developmentErrorResponse(error, "Could not offer the handover");
  }
}
