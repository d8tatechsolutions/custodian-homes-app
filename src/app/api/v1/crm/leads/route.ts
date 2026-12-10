import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { addLead, listLeads } from "@/lib/crm/leads";
import { LEAD_SOURCES, LEAD_STAGES } from "@/models/crm/Sales";

const objectId = z.string().refine(isValidObjectId, "Invalid id");

const input = z.object({
  developmentId: objectId,
  name: z.string().trim().min(2, "Enter the name").max(150),
  phone: z.string().trim().min(6, "Enter the mobile number").max(32),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email")
    .optional(),
  source: z.enum(LEAD_SOURCES),
  campaignId: objectId.optional(),
  assignTo: objectId.optional(),
  unitType: z.string().trim().max(80).optional(),
  budget: z.coerce.number().min(0).max(100_000_000_000).optional(),
  unitId: objectId.optional(),
  note: z.string().trim().max(2000).optional(),
  marketingConsent: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

/** Leads I may see, with filters. */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const p = new URL(request.url).searchParams;
  const project = p.get("project");
  const stage = p.get("stage");
  const score = p.get("score");
  const assigned = p.get("assigned");
  const campaign = p.get("campaign");
  try {
    const rows = await listLeads(actor, {
      developmentId: project && isValidObjectId(project) ? project : undefined,
      stage:
        stage === "open"
          ? "open"
          : stage && (LEAD_STAGES as readonly string[]).includes(stage)
            ? (stage as (typeof LEAD_STAGES)[number])
            : undefined,
      score: score === "hot" || score === "warm" || score === "cold" ? score : undefined,
      q: p.get("q")?.slice(0, 100) || undefined,
      assignedTo: assigned && isValidObjectId(assigned) ? assigned : undefined,
      campaignId: campaign && isValidObjectId(campaign) ? campaign : undefined,
      tag: p.get("tag")?.slice(0, 40) || undefined,
    });
    const filtered = score ? rows.filter((r) => r.score === score) : rows;
    return NextResponse.json({ data: filtered });
  } catch (error) {
    return crmErrorResponse(error, "Could not load leads");
  }
}

/** Adds a lead (walk-in, phone call, referral…); a known phone adds a note to its open lead. */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 40);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    const result = await addLead(write.actor, parsed.data);
    return NextResponse.json({ data: result }, { status: result.created ? 201 : 200 });
  } catch (error) {
    return crmErrorResponse(error, "Could not add the lead");
  }
}
