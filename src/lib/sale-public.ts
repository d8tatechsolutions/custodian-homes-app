import { BrokerProfile } from "@/models/BrokerProfile";
import { User } from "@/models/User";

/**
 * Public "Listed by" names for the brokers selling owners' homes: the agency
 * name, else the broker's name. Verified brokers only — a suspended broker's
 * name comes off the listing (the home stays, shown as the owner's).
 */
export async function brokerNamesFor(userIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return new Map();
  const [profiles, users] = await Promise.all([
    BrokerProfile.find({ userId: { $in: ids }, status: "verified" })
      .select("userId agencyName")
      .lean() as Promise<{ userId: string; agencyName?: string }[]>,
    User.find({ _id: { $in: ids } })
      .select("name")
      .lean() as Promise<{ _id: unknown; name?: string }[]>,
  ]);
  const name = new Map(users.map((u) => [String(u._id), u.name ?? ""]));
  return new Map(profiles.map((p) => [p.userId, p.agencyName || name.get(p.userId) || ""]));
}
