import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { developmentErrorResponse, firstIssue, ownerAccountActor } from "@/lib/development-api";
import { addProjectBroker, endProjectBroker } from "@/lib/developments";
import { rateLimit } from "@/lib/rate-limit";
import { resolveUserByContact } from "@/lib/user-identity";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const addInput = z
  .object({
    email: z.string().trim().max(320).optional(),
    phone: z.string().trim().max(32).optional(),
    commissionPercent: z.coerce.number().min(0.1, "Enter the commission").max(100),
  })
  .refine((v) => Boolean(v.email || v.phone), "Enter the broker's email or phone");

/** Adds a broker who may sell the project's units, at a commission. */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = addInput.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  const identity = await resolveUserByContact({
    email: parsed.data.email,
    phone: parsed.data.phone,
  });
  if (!identity.ok || !identity.user) {
    return NextResponse.json(
      { error: "No broker account was found for that contact." },
      { status: 404 },
    );
  }
  try {
    await addProjectBroker({
      developmentId: id,
      developerId: auth.userId,
      brokerUserId: String(identity.user._id ?? identity.user.id ?? ""),
      commissionPercent: parsed.data.commissionPercent,
    });
    return NextResponse.json({ data: { id } }, { status: 201 });
  } catch (error) {
    return developmentErrorResponse(error, "Could not add the broker");
  }
}

/** Stops a broker selling the project (?brokerUserId=). Commission already owed stays. */
export async function DELETE(request: NextRequest, ctx: RouteContext) {
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const brokerUserId = request.nextUrl.searchParams.get("brokerUserId") ?? "";
  if (!isValidObjectId(id) || !isValidObjectId(brokerUserId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    await endProjectBroker({ developmentId: id, developerId: auth.userId, brokerUserId });
    return NextResponse.json({ data: { id } });
  } catch (error) {
    return developmentErrorResponse(error, "Could not remove the broker");
  }
}
