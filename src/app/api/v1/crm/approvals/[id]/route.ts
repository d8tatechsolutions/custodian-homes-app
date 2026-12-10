import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { decideAndApply } from "@/lib/crm/approval-decide";
import { withdrawApproval } from "@/lib/crm/approvals";

const input = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["approve", "reject"]),
    note: z.string().trim().max(1000).optional(),
  }),
  z.object({ action: z.literal("withdraw") }),
]);

/** The developer approves (it is carried out at once) or rejects; the person who asked may withdraw. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 30);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    if (parsed.data.action === "withdraw") await withdrawApproval(write.actor, id);
    else {
      await decideAndApply(write.actor, id, {
        approve: parsed.data.action === "approve",
        note: parsed.data.note,
      });
    }
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the decision");
  }
}
