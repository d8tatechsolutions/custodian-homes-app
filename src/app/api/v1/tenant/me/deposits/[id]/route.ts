import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody, resolveTenantActor } from "@/app/api/v1/_helpers";
import { DepositError, disputeDeductions } from "@/lib/deposits";
import { rateLimit } from "@/lib/rate-limit";

const disputeInput = z.object({
  reason: z.string().trim().min(3, "Say what you disagree with").max(1000),
});

/** The tenant disputes deposit deductions within 7 days (decision DEP-2). */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const userId = await resolveTenantActor(request);
  if (userId instanceof NextResponse) return userId;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = disputeInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Say what you disagree with" },
      { status: 400 },
    );
  }
  try {
    await disputeDeductions({ id, tenantUserId: userId, reason: parsed.data.reason });
  } catch (error) {
    if (error instanceof DepositError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
  return NextResponse.json({ data: { id, status: "disputed" } });
}
