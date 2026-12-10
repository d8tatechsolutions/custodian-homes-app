import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { updateLobby } from "@/lib/crm/office";

const input = z.object({
  status: z.enum(["waiting", "with_staff", "served"]).optional(),
  hostUserId: z.string().refine(isValidObjectId).optional(),
  room: z.string().trim().max(60).optional(),
});

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 60);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    await updateLobby(write.actor, id, parsed.data);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save");
  }
}
