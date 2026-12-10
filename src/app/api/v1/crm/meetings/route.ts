import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { createMeeting, listMeetings } from "@/lib/crm/office";

const id = z.string().refine(isValidObjectId);
const input = z.object({
  kind: z.enum(["meeting", "site_visit"]),
  developmentId: id.optional(),
  title: z.string().trim().max(150).optional(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().nullable().optional(),
  place: z.string().trim().max(200).optional(),
  pickup: z
    .object({ place: z.string().trim().max(200), at: z.coerce.date().nullable() })
    .optional(),
  hostUserId: id.optional(),
  leadIds: z.array(id).max(30).optional(),
  sendDirections: z.boolean().optional(),
});

/** Meetings and site visits between `?from=` and `?to=` (default: this week and the next 4). */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const p = new URL(request.url).searchParams;
  const parse = (v: string | null, fallback: Date) => {
    const d = v ? new Date(v) : fallback;
    return Number.isNaN(d.getTime()) ? fallback : d;
  };
  const from = parse(p.get("from"), new Date(Date.now() - 7 * 86_400_000));
  let to = parse(p.get("to"), new Date(Date.now() + 35 * 86_400_000));
  if (to.getTime() - from.getTime() > 100 * 86_400_000)
    to = new Date(from.getTime() + 100 * 86_400_000);
  try {
    return NextResponse.json({ data: await listMeetings(actor, { from, to }) });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the calendar");
  }
}

export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 30);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ data: await createMeeting(write.actor, parsed.data) });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the meeting");
  }
}
