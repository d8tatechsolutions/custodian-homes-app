import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { listDefects } from "@/lib/crm/aftercare";
import { crmErrorResponse, crmRequestActor } from "@/lib/crm/api";

/** Defects reported by buyers (`?open=1`, `?project=`). */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const p = new URL(request.url).searchParams;
  const project = p.get("project");
  try {
    return NextResponse.json({
      data: await listDefects(actor, {
        open: p.get("open") === "1",
        developmentId: project && isValidObjectId(project) ? project : undefined,
      }),
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load defects");
  }
}
