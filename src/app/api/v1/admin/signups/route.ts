import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { User } from "@/models/User";

const TIMEZONE = "Africa/Nairobi";
const MONTHS = 12;

/** "YYYY-MM" keys for the last `count` months in Nairobi time, oldest first. */
export function lastMonthKeys(now: Date, count = MONTHS): string[] {
  // Nairobi is UTC+3 all year (no daylight saving).
  const local = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - i, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}

/**
 * New accounts per month for the last 12 months (platform admins only). Feeds
 * the "Platform reach" chart on the platform admin home.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "system-admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectToDatabase();
  const keys = lastMonthKeys(new Date());
  const [year, month] = keys[0].split("-").map(Number);
  // First day of the oldest month, 00:00 Nairobi time.
  const since = new Date(Date.UTC(year, month - 1, 1) - 3 * 60 * 60 * 1000);

  const rows = await User.aggregate<{ _id: string; count: number }>([
    { $match: { createdAt: { $gte: since } } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: TIMEZONE } },
        count: { $sum: 1 },
      },
    },
  ]);
  const byMonth = new Map(rows.map((row) => [row._id, row.count]));
  return NextResponse.json({
    data: keys.map((key) => ({ month: key, count: byMonth.get(key) ?? 0 })),
  });
}
