import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmWrite, validId } from "@/lib/crm/api";
import { cancelBulkMessage } from "@/lib/crm/messages";

/** Stops a queued bulk message (what was already sent stays sent). */
export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 20);
  if (write instanceof NextResponse) return write;
  try {
    await cancelBulkMessage(write.actor, id);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not stop the message");
  }
}
