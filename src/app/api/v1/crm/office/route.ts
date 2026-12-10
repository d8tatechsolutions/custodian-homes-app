import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { CrmError, requireCan } from "@/lib/crm/actor";
import { crmErrorResponse, crmRequestActor, crmWrite } from "@/lib/crm/api";
import { officeCode } from "@/lib/crm/office";

/** The office QR code's link (reception and the developer). */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    requireCan(actor, "lobby_manage");
    return NextResponse.json({ data: { path: `/office/${await officeCode(actor)}` } });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the office code");
  }
}

/** The developer makes a new code (the old printed one stops working). */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 5);
  if (write instanceof NextResponse) return write;
  try {
    if (write.actor.kind !== "developer")
      throw new CrmError("Only the developer can do this.", 403);
    return NextResponse.json({ data: { path: `/office/${await officeCode(write.actor, true)}` } });
  } catch (error) {
    return crmErrorResponse(error, "Could not make a new code");
  }
}
