import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmWrite, validId } from "@/lib/crm/api";
import { deleteTemplate } from "@/lib/crm/messages";

export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 30);
  if (write instanceof NextResponse) return write;
  try {
    await deleteTemplate(write.actor, id);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not delete the template");
  }
}
