import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { buyerPurchases } from "@/lib/development-views";
import { isHomeSeeker } from "@/lib/roles";

/** The signed-in buyer's reservations and payment plans. */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHomeSeeker(auth.role)) return NextResponse.json({ data: [] });
  return NextResponse.json({ data: await buyerPurchases(auth.userId) });
}
