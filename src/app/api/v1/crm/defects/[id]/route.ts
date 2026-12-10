import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { assignDefect, setDefectStatus } from "@/lib/crm/aftercare";
import { crmErrorResponse, crmWrite, validId, zodIssue } from "@/lib/crm/api";

const note = z.string().trim().max(1000).optional();
const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("assign"),
    vendorId: z.string().refine(isValidObjectId, "Choose the contractor"),
    note,
  }),
  z.object({ action: z.literal("fixed"), note }),
  z.object({ action: z.literal("rejected"), note }),
]);

/** Aftercare: send a defect to a contractor, mark it fixed (the buyer confirms) or reject it with a reason. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 30);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    if (parsed.data.action === "assign") await assignDefect(write.actor, id, parsed.data);
    else
      await setDefectStatus(write.actor, id, {
        status: parsed.data.action,
        note: parsed.data.note,
      });
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the defect");
  }
}
