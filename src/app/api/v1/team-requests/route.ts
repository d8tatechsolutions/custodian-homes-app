import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { getTeamOwnerId } from "@/lib/team-membership";
import { TeamMembership } from "@/models/TeamMembership";
import { User } from "@/models/User";

interface RequestRow {
  _id: unknown;
  ownerId: string;
  memberUserId: string;
  role: string;
  privileges?: string[];
  invitedName?: string;
  createdAt?: Date;
}

/**
 * Open team requests.
 * - `?view=received` (default for caretakers and custodians): requests sent to me.
 * - `?view=sent`: requests the owner's side sent and that are still waiting
 *   (owners; custodians see their owner's; platform admins pass `ownerId`).
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await connectToDatabase();

  const view = request.nextUrl.searchParams.get("view") === "sent" ? "sent" : "received";

  if (view === "received") {
    if (auth.role !== "caretaker" && auth.role !== "custodian" && auth.role !== "member") {
      return NextResponse.json({ data: [] });
    }
    const rows = await TeamMembership.find({ memberUserId: auth.userId, status: "pending" })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean<RequestRow[]>();
    const owners = await User.find({ _id: { $in: rows.map((r) => r.ownerId) } })
      .select("name")
      .lean<{ _id: unknown; name?: string }[]>();
    const ownerName = new Map(owners.map((o) => [String(o._id), o.name?.trim() || "An owner"]));
    return NextResponse.json({
      data: rows.map((row) => ({
        id: String(row._id),
        role: row.role,
        ownerName: ownerName.get(row.ownerId) ?? "An owner",
        createdAt: row.createdAt ?? null,
      })),
    });
  }

  let ownerId = "";
  if (auth.role === "admin") {
    ownerId = auth.userId;
  } else if (auth.role === "custodian") {
    ownerId = await getTeamOwnerId(auth.userId);
  } else if (auth.role === "system-admin") {
    const param = request.nextUrl.searchParams.get("ownerId") ?? "";
    if (param && !isValidObjectId(param)) {
      return NextResponse.json({ error: "Invalid owner id" }, { status: 400 });
    }
    ownerId = param;
  } else {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!ownerId) return NextResponse.json({ data: [] });

  const rows = await TeamMembership.find({
    ownerId,
    status: "pending",
    // Custodians manage caretakers only.
    ...(auth.role === "custodian" ? { role: "caretaker" } : {}),
  })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean<RequestRow[]>();
  const members = await User.find({ _id: { $in: rows.map((r) => r.memberUserId) } })
    .select("name email phone")
    .lean<{ _id: unknown; name?: string; email?: string; phone?: string }[]>();
  const memberById = new Map(members.map((m) => [String(m._id), m]));
  return NextResponse.json({
    data: rows.map((row) => {
      const member = memberById.get(row.memberUserId);
      return {
        id: String(row._id),
        role: row.role,
        name: member?.name?.trim() || row.invitedName || "",
        email: member?.email ?? "",
        phone: member?.phone ?? "",
        createdAt: row.createdAt ?? null,
      };
    }),
  });
}
