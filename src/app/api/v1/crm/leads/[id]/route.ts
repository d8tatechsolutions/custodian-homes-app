import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { addLeadNote, getLead, leadToClient, updateLead } from "@/lib/crm/leads";
import { LEAD_STAGES } from "@/models/crm/Sales";

const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update"),
    stage: z.enum(LEAD_STAGES).optional(),
    lostReason: z.string().trim().max(300).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    facts: z
      .object({
        siteVisitAttended: z.boolean().optional(),
        budgetConfirmed: z.boolean().optional(),
        depositReady: z.boolean().optional(),
      })
      .optional(),
    scoreOverride: z.enum(["", "hot", "warm", "cold"]).optional(),
    nextFollowUpAt: z.coerce.date().nullable().optional(),
    interest: z
      .object({
        unitType: z.string().trim().max(80).optional(),
        budget: z.coerce.number().min(0).max(100_000_000_000).optional(),
        unitId: z
          .string()
          .refine((v) => v === "" || isValidObjectId(v))
          .optional(),
      })
      .optional(),
    assignedToUserId: z
      .string()
      .refine((v) => v === "" || isValidObjectId(v))
      .optional(),
    name: z.string().trim().min(2).max(150).optional(),
    email: z.string().trim().toLowerCase().max(254).optional(),
    marketingConsent: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("note"),
    text: z.string().trim().min(1, "Write the note").max(2000),
    kind: z.enum(["note", "call", "sms", "email", "whatsapp", "meeting"]),
  }),
  z.object({ action: z.literal("to_client") }),
]);

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    return NextResponse.json({ data: await getLead(actor, id) });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the lead");
  }
}

/** Works a lead: stage, tags, facts, score, follow-up, notes, and making the client file. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 60);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  const body = parsed.data;
  try {
    if (body.action === "note") {
      await addLeadNote(write.actor, id, body);
      return NextResponse.json({ data: { ok: true } });
    }
    if (body.action === "to_client") {
      return NextResponse.json({ data: await leadToClient(write.actor, id) });
    }
    const { action: _action, ...update } = body;
    await updateLead(write.actor, id, update);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not update the lead");
  }
}
