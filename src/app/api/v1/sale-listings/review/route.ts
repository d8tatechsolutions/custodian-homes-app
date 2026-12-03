import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { latestChecks } from "@/lib/listing-check";
import { type SaleListingDoc, toOwnerSaleListing } from "@/lib/sales";
import { requireSystemAdmin } from "@/lib/system-admin-guard";
import { Property } from "@/models/Property";
import { SaleListing } from "@/models/SaleListing";
import { User } from "@/models/User";

const STATUSES = new Set(["submitted", "approved", "rejected", "sold", "all"]);

/**
 * System-admin list of owners' homes for sale (`?status=`): waiting for a
 * person (oldest first), or live (newest first, for spot checks). Includes
 * everything the automatic check found and the homes it matched.
 */
export async function GET(request: NextRequest) {
  const actor = await requireSystemAdmin(request);
  if (actor instanceof NextResponse) return actor;
  const raw = request.nextUrl.searchParams.get("status") ?? "submitted";
  const status = STATUSES.has(raw) ? raw : "submitted";
  const filter = status === "all" ? {} : { status };
  const sort: Record<string, 1 | -1> =
    status === "approved" ? { approvedAt: -1 } : { submittedAt: 1, updatedAt: -1 };
  const rows = (await SaleListing.find(filter).sort(sort).limit(300).lean()) as SaleListingDoc[];

  const [owners, properties, checks] = await Promise.all([
    User.find({ _id: { $in: [...new Set(rows.map((r) => r.ownerId))] } })
      .select("name email phone")
      .lean() as Promise<{ _id: unknown; name?: string; email?: string; phone?: string }[]>,
    Property.find({ _id: { $in: [...new Set(rows.map((r) => r.propertyId))] } })
      .select("title location")
      .lean() as Promise<{ _id: unknown; title?: string; location?: string }[]>,
    latestChecks(
      "sale",
      rows.filter((r) => r.status === "submitted").map((r) => String(r._id)),
    ),
  ]);
  const ownerById = new Map(owners.map((u) => [String(u._id), u]));
  const propertyById = new Map(properties.map((p) => [String(p._id), p]));
  return NextResponse.json({
    data: rows.map((r) => ({
      ...toOwnerSaleListing(r),
      allReasons: r.checkReasons ?? [],
      matches: checks.get(String(r._id))?.matches ?? [],
      owner: {
        name: ownerById.get(r.ownerId)?.name ?? "",
        email: ownerById.get(r.ownerId)?.email ?? "",
        phone: ownerById.get(r.ownerId)?.phone ?? "",
      },
      property: {
        title: propertyById.get(r.propertyId)?.title ?? "",
        location: propertyById.get(r.propertyId)?.location ?? "",
      },
    })),
  });
}
