import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor, validId } from "@/lib/crm/api";
import { projectLink } from "@/lib/crm/campaigns";
import { getStock } from "@/lib/crm/stock";

/** The project's unit grid, totals, typology and sales rules. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    const stock = await getStock(actor, id);
    return NextResponse.json({
      data: {
        ...stock,
        link: projectLink(id, actor.kind === "broker" ? actor.userId : undefined),
      },
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the project");
  }
}
