import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { crmErrorResponse, zodIssue } from "@/lib/crm/api";
import { officeByCode, qrCheckIn } from "@/lib/crm/office";
import { rateLimit } from "@/lib/rate-limit";

const input = z.object({
  code: z.string().trim().min(8).max(40),
  name: z.string().trim().min(2, "Enter your name").max(120),
  phone: z.string().trim().min(6, "Enter your mobile number").max(32),
  developmentId: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .optional(),
  purpose: z.string().trim().max(300).optional(),
  marketingConsent: z.boolean().optional(),
});

/** The office a QR code names, with its projects for the form (no account ids). */
export async function GET(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const office = await officeByCode(
    (new URL(request.url).searchParams.get("code") ?? "").slice(0, 40),
  );
  if (!office) return NextResponse.json({ error: "This code is not valid." }, { status: 404 });
  return NextResponse.json({ data: { name: office.name, projects: office.projects } });
}

/** A visitor scans the office QR code and checks in. */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 10 * 60_000, limit: 5 });
  if (limited instanceof NextResponse) return limited;
  const parsed = input.safeParse(await readJsonBody(request).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ data: await qrCheckIn(parsed.data) });
  } catch (error) {
    return crmErrorResponse(error, "Could not check you in");
  }
}
