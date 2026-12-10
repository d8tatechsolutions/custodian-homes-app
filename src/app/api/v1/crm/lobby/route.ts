import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { checkIn, listLobby } from "@/lib/crm/office";

const input = z.object({
  name: z.string().trim().min(2, "Enter the visitor's name").max(120),
  phone: z.string().trim().max(30).optional(),
  purpose: z.string().trim().max(300).optional(),
  hostUserId: z.string().refine(isValidObjectId).optional(),
  developmentId: z.string().refine(isValidObjectId).optional(),
});

/** Today's visitors at the office (`?day=YYYY-MM-DD`, Nairobi time). */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const value = new URL(request.url).searchParams.get("day");
  const day =
    value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+03:00`) : new Date();
  try {
    return NextResponse.json({
      data: await listLobby(actor, Number.isNaN(day.getTime()) ? new Date() : day),
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the lobby");
  }
}

/** Reception checks a visitor in. */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 60);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ data: await checkIn(write.actor, parsed.data) });
  } catch (error) {
    return crmErrorResponse(error, "Could not check the visitor in");
  }
}
