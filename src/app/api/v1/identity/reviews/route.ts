import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { decideReview, IdentityError, reviewQueue } from "@/lib/identity";
import { rateLimit } from "@/lib/rate-limit";

const input = z.object({
  sessionId: z
    .string()
    .trim()
    .min(8)
    .max(100)
    .regex(/^[A-Za-z0-9-]+$/),
  approve: z.boolean(),
});

/** Identity checks waiting for a person (system administrator only). */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "system-admin")
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json(
    { data: await reviewQueue() },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "system-admin")
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = input.safeParse(await readJsonBody(request).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the details" }, { status: 400 });
  try {
    await decideReview({ ...parsed.data, byUserId: auth.userId });
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    if (error instanceof IdentityError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[identity review]", error);
    return NextResponse.json({ error: "Could not save the decision" }, { status: 500 });
  }
}
