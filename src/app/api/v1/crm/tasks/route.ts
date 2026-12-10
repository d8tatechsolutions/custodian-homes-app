import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { createTask, listTasks } from "@/lib/crm/office";

const id = z.string().refine(isValidObjectId);
const input = z.object({
  title: z.string().trim().min(2, "Name the task").max(200),
  details: z.string().trim().max(2000).optional(),
  assigneeUserId: id.optional(),
  dueAt: z.coerce.date().nullable().optional(),
  kind: z.enum(["general", "follow_up", "call", "document", "payment"]).optional(),
  leadId: id.optional(),
  clientId: id.optional(),
  reservationId: id.optional(),
  developmentId: id.optional(),
});

/** Sales tasks: `?mine=1`, `?status=open|done`. */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const p = new URL(request.url).searchParams;
  try {
    return NextResponse.json({
      data: await listTasks(actor, {
        mine: p.get("mine") === "1",
        status: p.get("status") === "done" ? "done" : "open",
      }),
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load tasks");
  }
}

export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 60);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ data: await createTask(write.actor, parsed.data) });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the task");
  }
}
