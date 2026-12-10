import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { type CrmActor, CrmError, crmActor } from "@/lib/crm/actor";
import { DevelopmentError } from "@/lib/developments";
import { publicErrorMessage } from "@/lib/public-error";
import { rateLimit } from "@/lib/rate-limit";

/** Error response for CRM routes: own domain errors pass through; anything else is generic. */
export function crmErrorResponse(error: unknown, fallback: string): NextResponse {
  if (error instanceof CrmError || error instanceof DevelopmentError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[crm]", error);
  return NextResponse.json(
    { error: publicErrorMessage(error, fallback, [CrmError, DevelopmentError]) },
    { status: 500 },
  );
}

/**
 * The actor for a CRM request. A broker who sells for several developers names
 * the developer with `?developer=<id>`; staff and developers never need it.
 */
export async function crmRequestActor(request: NextRequest): Promise<CrmActor | NextResponse> {
  const developer = new URL(request.url).searchParams.get("developer") ?? undefined;
  if (developer && !isValidObjectId(developer)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return crmActor(request, developer);
}

/** Rate limit + actor for a CRM write. */
export async function crmWrite(
  request: NextRequest,
  limit = 30,
): Promise<{ actor: CrmActor; body: unknown } | NextResponse> {
  const limited = await rateLimit(request, { windowMs: 60_000, limit });
  if (limited instanceof NextResponse) return limited;
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const body = await readJsonBody(request).catch(() => null);
  return { actor, body };
}

export const zodIssue = (error: { issues: { message: string }[] }) =>
  error.issues[0]?.message ?? "Check the details";

/** An id from the route params, or a 404. */
export function validId(id: string): NextResponse | null {
  return isValidObjectId(id) ? null : NextResponse.json({ error: "Not found" }, { status: 404 });
}
