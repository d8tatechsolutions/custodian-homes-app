import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { closeMeeting } from "@/lib/crm/office";

const input = z.object({
  status: z.enum(["done", "cancelled"]),
  outcome: z.string().trim().max(2000).optional(),
  nextStep: z.string().trim().max(500).optional(),
  attendance: z
    .array(
      z.object({
        leadId: z.string().refine(isValidObjectId),
        attendance: z.enum(["attended", "no_show"]),
      }),
    )
    .max(30)
    .optional(),
});

/** Closes a meeting: who came, the outcome and the next step (follow-up tasks are made the next morning). */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 30);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    await closeMeeting(write.actor, id, parsed.data);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the meeting");
  }
}
