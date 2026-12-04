import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { isHomeSeeker } from "@/lib/roles";
import { receivedTenancyRequests } from "@/lib/tenancy-requests";

/** Tenancy invitations waiting for the signed-in member (or tenant) to answer. */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHomeSeeker(auth.role)) return NextResponse.json({ data: [] });
  return NextResponse.json({ data: await receivedTenancyRequests(auth.userId) });
}
