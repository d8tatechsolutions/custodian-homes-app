import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor } from "@/lib/crm/api";
import { readLeadSheet } from "@/lib/crm/lead-rules";
import { importLeads } from "@/lib/crm/leads";
import { sheetFromRequest } from "@/lib/crm/sheet";
import { rateLimit } from "@/lib/rate-limit";

/** Imports leads from an Excel or CSV file (first row: Name, Phone, Email, Unit type, Budget, Notes). */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 5 });
  if (limited instanceof NextResponse) return limited;
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const params = new URL(request.url).searchParams;
  const project = params.get("project") ?? "";
  const campaign = params.get("campaign") ?? "";
  if (!isValidObjectId(project))
    return NextResponse.json({ error: "Choose the project" }, { status: 400 });
  if (campaign && !isValidObjectId(campaign))
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  const rows = await sheetFromRequest(request);
  if ("error" in rows) return NextResponse.json({ error: rows.error }, { status: 400 });
  const { leads, skipped } = readLeadSheet(rows);
  if (leads.length === 0) {
    return NextResponse.json(
      { error: "No rows with a name and phone. The first row must name the columns." },
      { status: 400 },
    );
  }
  try {
    const result = await importLeads(actor, {
      developmentId: project,
      leads,
      campaignId: campaign || undefined,
    });
    return NextResponse.json({ data: { ...result, invalid: result.invalid + skipped } });
  } catch (error) {
    return crmErrorResponse(error, "Could not import the leads");
  }
}
