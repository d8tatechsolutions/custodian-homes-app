import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody, resolveTenantActor, resolveTenantIds } from "@/app/api/v1/_helpers";
import { ChargeDisputeError, disputeCharge } from "@/lib/charge-disputes";
import { rateLimit } from "@/lib/rate-limit";

const input = z.object({
  reason: z.string().trim().min(5, "Say what you disagree with").max(1000),
});

/** TSK-2: the tenant disputes a repair charge within 7 days of it being issued. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const userId = await resolveTenantActor(request);
  if (userId instanceof NextResponse) return userId;
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  try {
    await disputeCharge({
      invoiceId: id,
      tenantIds: await resolveTenantIds(userId),
      reason: parsed.data.reason,
    });
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    if (error instanceof ChargeDisputeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
