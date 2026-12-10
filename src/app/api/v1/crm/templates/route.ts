import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { listTemplates, saveTemplate } from "@/lib/crm/messages";

const input = z.object({
  id: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .optional(),
  name: z.string().trim().min(2, "Name the template").max(100),
  channel: z.enum(["email", "sms"]),
  subject: z.string().trim().max(200).optional(),
  body: z.string().trim().min(2, "Write the message").max(5000),
});

export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    const rows = await listTemplates(actor);
    return NextResponse.json({
      data: rows.map((r) => ({
        id: String(r._id),
        name: r.name,
        channel: r.channel,
        subject: r.subject,
        body: r.body,
      })),
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load templates");
  }
}

export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 30);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ data: await saveTemplate(write.actor, parsed.data) });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the template");
  }
}
