import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { crmErrorResponse, zodIssue } from "@/lib/crm/api";
import { claimPurchase } from "@/lib/crm/buyer";
import { rateLimit } from "@/lib/rate-limit";

const input = z.object({ code: z.string().trim().min(6, "Enter the buyer code").max(12) });

/** A buyer links the developer's file to their account with the code on their offer letter. */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 15 * 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = input.safeParse(await readJsonBody(request).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ data: await claimPurchase(auth.userId, parsed.data.code) });
  } catch (error) {
    return crmErrorResponse(error, "Could not link the purchase");
  }
}
