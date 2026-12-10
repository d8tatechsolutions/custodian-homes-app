import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { setTaskStatus } from "@/lib/crm/office";

const input = z.object({ status: z.enum(["open", "done", "cancelled"]) });

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 60);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    await setTaskStatus(write.actor, id, parsed.data.status);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the task");
  }
}
