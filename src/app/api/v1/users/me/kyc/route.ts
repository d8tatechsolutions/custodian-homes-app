import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { idNumberInput } from "@/lib/kyc";
import { getKyc, KycError, saveIdNumber } from "@/lib/kyc-service";
import { rateLimit } from "@/lib/rate-limit";

/**
 * The signed-in account's Identity & verification (decision 2026-12-05). Only
 * ever the caller's own record: there is no id in the path.
 */

/**
 * Only KycError messages are written for the user; anything else (a database
 * or code error) is logged and answered with the generic text.
 */
function errorResponse(error: unknown, fallback: string) {
  if (error instanceof KycError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[kyc] internal error replaced by a generic message:", fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ data: await getKyc(auth.userId) }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Could not load your details");
  }
}

/** Saves or clears the ID number: `{ "idNumber": "12345678" }` (or ""). */
export async function PUT(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = idNumberInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the ID number" },
      { status: 400 },
    );
  }
  try {
    const data = await saveIdNumber(auth.userId, parsed.data.idNumber, {
      userId: auth.userId,
      role: auth.role,
    });
    return NextResponse.json({ data }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Could not save your ID number");
  }
}
