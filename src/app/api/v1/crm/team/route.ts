import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requireDeveloper } from "@/lib/crm/actor";
import { crmErrorResponse, crmRequestActor } from "@/lib/crm/api";
import { listSalesTeam } from "@/lib/crm/team";

/** The developer's team with sales titles and permissions (developer only). */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    requireDeveloper(actor);
    return NextResponse.json({ data: await listSalesTeam(actor.developerId) });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the team");
  }
}
