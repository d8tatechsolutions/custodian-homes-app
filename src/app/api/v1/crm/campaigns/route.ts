import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { listCampaigns, saveCampaign } from "@/lib/crm/campaigns";
import { CAMPAIGN_CHANNELS } from "@/models/crm/Sales";

const money = z.coerce.number().min(0).max(100_000_000_000);
const input = z.object({
  id: z.string().refine(isValidObjectId).optional(),
  name: z.string().trim().min(2, "Name the campaign").max(150),
  developmentId: z.string().refine(isValidObjectId, "Choose the project"),
  channel: z.enum(CAMPAIGN_CHANNELS),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
  budget: money.optional(),
  spent: money.optional(),
  status: z.enum(["active", "ended"]).optional(),
});

export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    return NextResponse.json({ data: await listCampaigns(actor) });
  } catch (error) {
    return crmErrorResponse(error, "Could not load campaigns");
  }
}

/** Adds or changes a campaign; its tracked link is made once. */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 20);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ data: await saveCampaign(write.actor, parsed.data) });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the campaign");
  }
}
