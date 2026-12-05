import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { VERIFICATION_STATUSES, type VerificationStatus } from "@/lib/verification";
import { verificationQueue } from "@/lib/verification-service";

/** Accounts waiting to be verified, or recently decided (system administrator only). */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "system-admin")
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const param = request.nextUrl.searchParams.get("status") ?? "pending";
  const status = (VERIFICATION_STATUSES as readonly string[]).includes(param)
    ? (param as VerificationStatus)
    : "pending";
  // Carries ID numbers: never stored by a browser or cache.
  return NextResponse.json(
    { data: await verificationQueue(status) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
