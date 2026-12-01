import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

/** At most this many ids per list (a large owner still gets a quick answer). */
const LIMIT = 1000;

/**
 * GET /api/v1/users/me/homes — which homes the signed-in person owns, manages
 * or lives in, so public pages can label them "Yours" / "You manage" /
 * "Your home" (decision 2026-12-01). Ids only, never cached: it depends on who
 * is signed in, so the public listing responses stay the same for everyone.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await connectToDatabase();
  const userId = auth.userId;

  const [owned, assignments, units] = await Promise.all([
    Property.find({ ownerId: userId, deletedAt: null }).select("_id").limit(LIMIT).lean(),
    ManagementAssignment.find({ principalUserId: userId, status: "active" })
      .select("propertyId")
      .limit(LIMIT)
      .lean(),
    Unit.find({ tenantId: userId, deletedAt: null }).select("propertyId").limit(LIMIT).lean(),
  ]);

  const ownedIds = [...new Set(owned.map((p) => String(p._id)))];
  const ownedSet = new Set(ownedIds);
  // An owner's own assignment on their property is ownership, not management.
  const managed = [
    ...new Set(assignments.map((a) => String(a.propertyId)).filter((id) => !ownedSet.has(id))),
  ];
  const livedIn = [...new Set(units.map((u) => String(u.propertyId)))];

  return NextResponse.json(
    { data: { owned: ownedIds, managed, livedIn } },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
