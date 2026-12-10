import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { getTeamOwnerIds, teamPrivilegesFor, teamPropertyIds } from "@/lib/team-privileges";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { User } from "@/models/User";

/**
 * The teams the signed-in caretaker, agent or custodian is on: each owner's id
 * and name, which of the person's assigned properties belong to that team and
 * the switches that owner gave them
 * (so an agent on several teams sees each item labelled with its owner,
 * decision 2026-12-10). `ownerName` is the first team, as before.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "caretaker" && auth.role !== "custodian") {
    return NextResponse.json({ data: null });
  }
  await connectToDatabase();
  const ownerIds = await getTeamOwnerIds(auth.userId);
  if (ownerIds.length === 0) return NextResponse.json({ data: null });

  const [owners, assignments, me] = await Promise.all([
    User.find({ _id: { $in: ownerIds } })
      .select("name")
      .lean<{ _id: unknown; name?: string }[]>(),
    ManagementAssignment.find({ principalUserId: auth.userId, status: "active" })
      .select("propertyId")
      .lean<{ propertyId?: string }[]>(),
    User.findById(auth.userId).select("privileges").lean<{ privileges?: string[] } | null>(),
  ]);
  const nameOf = new Map(owners.map((o) => [String(o._id), o.name?.trim() || "Your owner"]));
  const assigned = new Set(assignments.map((a) => String(a.propertyId ?? "")).filter(Boolean));

  const teams = await Promise.all(
    ownerIds.map(async (id) => ({
      id,
      name: nameOf.get(id) ?? "Your owner",
      propertyIds: (await teamPropertyIds(id)).filter((p) => assigned.has(p)),
      // The person's own switches on this team (each owner sets theirs).
      privileges:
        ownerIds.length > 1
          ? ((await teamPrivilegesFor([auth.userId], [id])).get(auth.userId) ?? [])
          : (me?.privileges ?? []),
    })),
  );
  return NextResponse.json({
    data: { ownerName: teams[0]?.name ?? "Your owner", teams },
  });
}
