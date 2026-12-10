import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor } from "@/lib/crm/api";
import { salesReport } from "@/lib/crm/reports";

function day(value: string | null, end: boolean): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${end ? "23:59:59.999" : "00:00:00"}+03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The sales report for a period (default: the last 30 days). */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const p = new URL(request.url).searchParams;
  const to = day(p.get("to"), true) ?? new Date();
  const from = day(p.get("from"), false) ?? new Date(to.getTime() - 30 * 86_400_000);
  if (from > to)
    return NextResponse.json({ error: "The start must be before the end" }, { status: 400 });
  const project = p.get("project");
  try {
    return NextResponse.json({
      data: await salesReport(actor, {
        from,
        to,
        developmentId: project && isValidObjectId(project) ? project : undefined,
      }),
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the report");
  }
}
