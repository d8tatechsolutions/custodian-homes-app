import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor } from "@/lib/crm/api";
import { booksOf, moneyOverview } from "@/lib/crm/money";

/** Totals, arrears aging, the arrears list and cashflow (developer and finance). */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const project = new URL(request.url).searchParams.get("project");
  try {
    const [overview, books] = await Promise.all([
      moneyOverview(actor, {
        developmentId: project && isValidObjectId(project) ? project : undefined,
      }),
      booksOf(actor),
    ]);
    return NextResponse.json({ data: { ...overview, books } });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the money page");
  }
}
