import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { brokerDevelopments } from "@/lib/development-views";

/** Developments the signed-in broker sells. */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "broker") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json({ data: await brokerDevelopments(auth.userId) });
}
