import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { DevelopmentBroker } from "@/models/Development";
import { User } from "@/models/User";

/** Brokers: the developers whose projects they sell (to choose one in the sales system). */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "broker") return NextResponse.json({ data: [] });
  await connectToDatabase();
  const rows = (await DevelopmentBroker.find({ brokerUserId: auth.userId, status: "active" })
    .select("developerId")
    .lean()) as { developerId: string }[];
  const ids = [...new Set(rows.map((r) => r.developerId))];
  const people = (await User.find({ _id: { $in: ids }, isActive: true })
    .select("name")
    .sort({ name: 1 })
    .lean()) as { _id: unknown; name?: string }[];
  return NextResponse.json({
    data: people.map((p) => ({ id: String(p._id), name: p.name ?? "" })),
  });
}
