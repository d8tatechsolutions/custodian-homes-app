import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmWrite, zodIssue } from "@/lib/crm/api";
import { bulkInput } from "@/lib/crm/client-api";
import { previewAudience } from "@/lib/crm/messages";

/** How many people a bulk message would reach, and how many are skipped (no consent or opted out). */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 60);
  if (write instanceof NextResponse) return write;
  const parsed = bulkInput
    .pick({ channel: true, purpose: true, audience: true })
    .safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ data: await previewAudience(write.actor, parsed.data) });
  } catch (error) {
    return crmErrorResponse(error, "Could not count the audience");
  }
}
