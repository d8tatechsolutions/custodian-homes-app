import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { getTeamOwnerId } from "@/lib/team-membership";
import { User } from "@/models/User";

/** The team the signed-in caretaker, agent or custodian is on (owner's name only). */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "caretaker" && auth.role !== "custodian") {
    return NextResponse.json({ data: null });
  }
  await connectToDatabase();
  const ownerId = await getTeamOwnerId(auth.userId);
  if (!ownerId) return NextResponse.json({ data: null });
  const owner = await User.findById(ownerId).select("name").lean<{ name?: string } | null>();
  return NextResponse.json({ data: { ownerName: owner?.name?.trim() || "Your owner" } });
}
