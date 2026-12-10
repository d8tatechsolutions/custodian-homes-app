import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { bulkInput } from "@/lib/crm/client-api";
import { listBulkMessages, queueBulkMessage } from "@/lib/crm/messages";

export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    return NextResponse.json({ data: await listBulkMessages(actor) });
  } catch (error) {
    return crmErrorResponse(error, "Could not load messages");
  }
}

/** Queues a bulk email or SMS; it goes out in batches over the next runs. */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 10);
  if (write instanceof NextResponse) return write;
  const parsed = bulkInput
    .extend({ body: z.string().trim().min(2, "Write the message").max(5000) })
    .safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  if (parsed.data.audience.developmentId && !isValidObjectId(parsed.data.audience.developmentId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    return NextResponse.json({ data: await queueBulkMessage(write.actor, parsed.data) });
  } catch (error) {
    return crmErrorResponse(error, "Could not queue the message");
  }
}
