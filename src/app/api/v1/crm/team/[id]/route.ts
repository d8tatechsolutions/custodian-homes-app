import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireDeveloper } from "@/lib/crm/actor";
import { crmErrorResponse, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { SALES_PERMISSIONS, SALES_TITLES } from "@/lib/crm/permissions";
import { setTeamTitle } from "@/lib/crm/team";

const input = z.object({
  title: z.enum(["caretaker", "agent", ...SALES_TITLES]),
  permissions: z.array(z.enum(SALES_PERMISSIONS)).max(SALES_PERMISSIONS.length).optional(),
});

/** Gives a team member a title (Sales agent, Front desk, Finance…) and switches permissions. */
export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 30);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    requireDeveloper(write.actor);
    const member = await setTeamTitle({
      developerId: write.actor.developerId,
      memberId: id,
      title: parsed.data.title,
      permissions: parsed.data.permissions,
    });
    return NextResponse.json({ data: member });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the title");
  }
}
