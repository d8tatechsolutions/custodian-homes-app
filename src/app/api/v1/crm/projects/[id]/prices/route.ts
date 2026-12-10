import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { requestApproval } from "@/lib/crm/approvals";
import { changePrices, loadProject } from "@/lib/crm/stock";

const input = z.object({
  prices: z
    .array(
      z.object({
        unitId: z.string().refine(isValidObjectId, "Invalid id"),
        price: z.number().min(1, "Enter a price").max(100_000_000_000).nullable(),
      }),
    )
    .min(1)
    .max(1000),
  reason: z.string().trim().max(500).optional(),
});

/** The developer sets prices; staff with booking rights ask for a price change (approval). */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 20);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  const { actor } = write;
  try {
    await loadProject(actor, id);
    if (actor.kind === "developer") {
      const result = await changePrices(actor.developerId, {
        developmentId: id,
        prices: parsed.data.prices,
        byUserId: actor.userId,
      });
      return NextResponse.json({ data: result });
    }
    if (actor.kind === "broker" || !actor.permissions.includes("bookings_make")) {
      return NextResponse.json({ error: "You don't have access to this." }, { status: 403 });
    }
    if (!parsed.data.reason || parsed.data.reason.length < 3) {
      return NextResponse.json({ error: "Say why" }, { status: 400 });
    }
    const { id: approvalId } = await requestApproval(actor, {
      kind: "price_change",
      developmentId: id,
      payload: { prices: parsed.data.prices },
      reason: parsed.data.reason,
    });
    return NextResponse.json({ data: { approvalId } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the prices");
  }
}
