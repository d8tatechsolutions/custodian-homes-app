import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { currencyOf } from "@/lib/currency";
import { saleActor } from "@/lib/sale-access";
import { brokerDisplayName } from "@/lib/sale-requests";
import { SaleCommission } from "@/models/SaleCommission";
import { User } from "@/models/User";

interface CommissionRow {
  _id: unknown;
  saleListingId: string;
  ownerId: string;
  brokerUserId: string;
  title?: string;
  finalPrice: number;
  rateBps: number;
  amount: number;
  currency?: string;
  status: string;
  paidMarkedAt?: Date | null;
  paidNote?: string;
  confirmedAt?: Date | null;
  disputedAt?: Date | null;
  disputeReason?: string;
  resolvedAt?: Date | null;
  resolutionNote?: string;
  createdAt?: Date;
}

/**
 * Sale commissions: owners see what they owe on their homes, brokers what
 * they are owed, the system admin all of them (`?status=disputed` for the queue).
 */
export async function GET(request: NextRequest) {
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  let filter: Record<string, unknown>;
  if (actor.role === "admin") filter = { ownerId: actor.userId };
  else if (actor.role === "broker") filter = { brokerUserId: actor.userId };
  else if (actor.role === "system-admin") filter = {};
  else return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const status = request.nextUrl.searchParams.get("status");
  if (status && ["owed", "paid", "confirmed", "disputed", "cancelled"].includes(status)) {
    filter.status = status;
  }
  const rows = (await SaleCommission.find(filter)
    .sort({ createdAt: -1 })
    .limit(300)
    .lean()) as CommissionRow[];

  const brokerIds = [...new Set(rows.map((r) => r.brokerUserId))];
  const brokerNames = new Map(
    await Promise.all(brokerIds.map(async (id) => [id, await brokerDisplayName(id)] as const)),
  );
  // Owner names only for the system admin, who settles disputes between the two.
  const ownerNames = new Map<string, string>();
  if (actor.role === "system-admin") {
    const owners = (await User.find({ _id: { $in: [...new Set(rows.map((r) => r.ownerId))] } })
      .select("name")
      .lean()) as { _id: unknown; name?: string }[];
    for (const o of owners) ownerNames.set(String(o._id), o.name ?? "");
  }
  return NextResponse.json({
    data: rows.map((r) => ({
      _id: String(r._id),
      saleListingId: r.saleListingId,
      title: r.title ?? "",
      finalPrice: r.finalPrice,
      rateBps: r.rateBps,
      amount: r.amount,
      currency: currencyOf(r.currency),
      status: r.status,
      paidMarkedAt: r.paidMarkedAt ?? null,
      paidNote: r.paidNote ?? "",
      confirmedAt: r.confirmedAt ?? null,
      disputedAt: r.disputedAt ?? null,
      disputeReason: r.disputeReason ?? "",
      resolvedAt: r.resolvedAt ?? null,
      resolutionNote: r.resolutionNote ?? "",
      createdAt: r.createdAt ?? null,
      brokerName: brokerNames.get(r.brokerUserId) ?? "",
      ownerName: ownerNames.get(r.ownerId) ?? "",
    })),
  });
}
