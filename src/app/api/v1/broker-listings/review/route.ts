import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { type BrokerListingDoc, toPrivateBrokerListing } from "@/lib/broker-listings";
import { latestChecks } from "@/lib/listing-check";
import { requireSystemAdmin } from "@/lib/system-admin-guard";
import { BrokerListing } from "@/models/BrokerListing";
import { BrokerProfile } from "@/models/BrokerProfile";
import { User } from "@/models/User";

const STATUSES = new Set(["submitted", "approved", "rejected", "all"]);

/**
 * System-admin list of brokers' own listings (`?status=`): waiting for a
 * person (oldest first), or live (newest first, for spot checks of mandate
 * letters). Includes everything the automatic check found.
 */
export async function GET(request: NextRequest) {
  const actor = await requireSystemAdmin(request);
  if (actor instanceof NextResponse) return actor;
  const raw = request.nextUrl.searchParams.get("status") ?? "submitted";
  const status = STATUSES.has(raw) ? raw : "submitted";
  const filter = status === "all" ? {} : { status };
  const sort: Record<string, 1 | -1> =
    status === "approved" ? { approvedAt: -1 } : { submittedAt: 1, updatedAt: -1 };
  const rows = (await BrokerListing.find(filter)
    .sort(sort)
    .limit(300)
    .lean()) as BrokerListingDoc[];

  const brokerIds = [...new Set(rows.map((r) => r.brokerUserId))];
  const [users, profiles, checks] = await Promise.all([
    User.find({ _id: { $in: brokerIds } })
      .select("name email phone")
      .lean() as Promise<{ _id: unknown; name?: string; email?: string; phone?: string }[]>,
    BrokerProfile.find({ userId: { $in: brokerIds } })
      .select("userId agencyName status")
      .lean() as Promise<{ userId: string; agencyName?: string; status?: string }[]>,
    latestChecks(
      "broker",
      rows.filter((r) => r.status === "submitted").map((r) => String(r._id)),
    ),
  ]);
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const profileById = new Map(profiles.map((p) => [p.userId, p]));

  return NextResponse.json({
    data: rows.map((r) => ({
      ...toPrivateBrokerListing(r),
      allReasons: r.checkReasons ?? [],
      matches: checks.get(String(r._id))?.matches ?? [],
      broker: {
        name: userById.get(r.brokerUserId)?.name ?? "",
        email: userById.get(r.brokerUserId)?.email ?? "",
        phone: userById.get(r.brokerUserId)?.phone ?? "",
        agency: profileById.get(r.brokerUserId)?.agencyName ?? "",
        profileStatus: profileById.get(r.brokerUserId)?.status ?? "",
      },
    })),
  });
}
