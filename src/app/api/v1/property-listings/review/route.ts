import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { currencyOf } from "@/lib/currency";
import { AUTO_REVIEWER, latestChecks } from "@/lib/listing-check";
import { connectToDatabase } from "@/lib/mongoose";
import { requireSystemAdmin } from "@/lib/system-admin-guard";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

type Row = {
  _id: unknown;
  ownerId?: string;
  title: string;
  location: string;
  description?: string;
  images?: string[];
  price?: number;
  published?: boolean;
  listingCheck?: {
    status?: string;
    checkedAt?: Date | null;
    reviewedByUserId?: string;
    reviewedAt?: Date | null;
  };
  updatedAt?: Date;
};

/**
 * System-admin list of Find a Home properties (`?status=under_review|live`):
 * those the automatic check sent to a person (oldest first, with everything it
 * found), or those on Find a Home now (most recently checked first) for spot
 * checks and take-downs.
 */
export async function GET(request: NextRequest) {
  const actor = await requireSystemAdmin(request);
  if (actor instanceof NextResponse) return actor;
  await connectToDatabase();
  const live = request.nextUrl.searchParams.get("status") === "live";
  const rows = (await Property.find(
    live
      ? { published: true, deletedAt: null }
      : { "listingCheck.status": "under_review", deletedAt: null },
  )
    .sort(live ? { "listingCheck.reviewedAt": -1, updatedAt: -1 } : { "listingCheck.checkedAt": 1 })
    .limit(live ? 100 : 300)
    .select(
      "ownerId title location description images price currency published listingCheck updatedAt",
    )
    .lean()) as Row[];

  const [owners, checks] = await Promise.all([
    User.find({ _id: { $in: [...new Set(rows.map((r) => r.ownerId).filter(Boolean))] } })
      .select("name email phone")
      .lean() as Promise<{ _id: unknown; name?: string; email?: string; phone?: string }[]>,
    latestChecks(
      "property",
      rows.map((r) => String(r._id)),
    ),
  ]);
  const ownerById = new Map(owners.map((u) => [String(u._id), u]));
  return NextResponse.json({
    data: rows.map((r) => {
      const latest = checks.get(String(r._id));
      const owner = ownerById.get(r.ownerId ?? "");
      return {
        _id: String(r._id),
        title: r.title,
        location: r.location,
        description: r.description ?? "",
        images: r.images ?? [],
        price: r.price ?? 0,
        currency: currencyOf((r as { currency?: string }).currency),
        published: Boolean(r.published),
        status: r.listingCheck?.status ?? "none",
        checkedAt: r.listingCheck?.checkedAt ?? null,
        autoApproved: r.listingCheck?.reviewedByUserId === AUTO_REVIEWER,
        reasons: latest?.reasons ?? [],
        matches: latest?.matches ?? [],
        owner: { name: owner?.name ?? "", email: owner?.email ?? "", phone: owner?.phone ?? "" },
      };
    }),
  });
}
