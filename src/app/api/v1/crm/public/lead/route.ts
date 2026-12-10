import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { crmErrorResponse, zodIssue } from "@/lib/crm/api";
import { brokerOnProject, captureLead, resolveLeadCode } from "@/lib/crm/leads";
import { rateLimit } from "@/lib/rate-limit";

const input = z.object({
  code: z.string().trim().min(1).max(24),
  b: z.string().trim().max(24).optional(),
  name: z.string().trim().min(2, "Enter your name").max(120),
  phone: z.string().trim().min(6, "Enter your mobile number").max(32),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email")
    .optional(),
  unitType: z.string().trim().max(60).optional(),
  budget: z.coerce.number().min(0).max(100_000_000_000).optional(),
  message: z.string().trim().max(1000).optional(),
  marketingConsent: z.boolean().optional(),
  /** Left empty by people; bots fill every field. */
  website: z.string().max(200).optional(),
});

/** The public enquiry form on a project or campaign link (/p/<code>). */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 10 * 60_000, limit: 5 });
  if (limited instanceof NextResponse) return limited;
  const parsed = input.safeParse(await readJsonBody(request).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  const body = parsed.data;
  if (body.website) return NextResponse.json({ data: { ok: true } });
  try {
    const target = await resolveLeadCode(body.code);
    if (!target)
      return NextResponse.json({ error: "This link is no longer active." }, { status: 404 });
    const broker =
      body.b && (await brokerOnProject(target.developmentId, body.b)) ? body.b : undefined;
    await captureLead({
      developerId: target.developerId,
      developmentId: target.developmentId,
      name: body.name,
      phone: body.phone,
      email: body.email || undefined,
      source: broker ? "broker_link" : target.source,
      campaignId: target.campaignId || undefined,
      brokerUserId: broker,
      registeredByUserId: "",
      unitType: body.unitType,
      budget: body.budget,
      note: body.message,
      marketingConsent: body.marketingConsent === true,
    });
    // The same answer for new and repeat enquiries.
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not send your enquiry");
  }
}
