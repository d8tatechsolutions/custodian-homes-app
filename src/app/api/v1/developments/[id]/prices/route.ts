import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { developmentErrorResponse, firstIssue, ownerAccountActor } from "@/lib/development-api";
import { setPrices } from "@/lib/developments";
import { rateLimit } from "@/lib/rate-limit";

const pricesInput = z.object({
  prices: z
    .array(
      z.object({
        unitId: z.string().refine(isValidObjectId, "Invalid unit"),
        price: z.coerce.number().min(1).max(100_000_000_000).nullable(),
      }),
    )
    .max(2000),
});

/** The price list: a price per unit, or null to take a unit off sale. */
export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = pricesInput.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  try {
    await setPrices(id, auth.userId, parsed.data.prices);
    return NextResponse.json({ data: { id } });
  } catch (error) {
    return developmentErrorResponse(error, "Could not save the prices");
  }
}
