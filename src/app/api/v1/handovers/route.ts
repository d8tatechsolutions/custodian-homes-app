import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ownerAccountActor } from "@/lib/development-api";
import { handoversFor } from "@/lib/developments";

/** Buildings developers offered to hand over to the signed-in owner. */
export async function GET(request: NextRequest) {
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ data: await handoversFor(auth.userId) });
}
