/**
 * GET /api/v1/admin/property-claims
 *
 * Property claims with the property and claimant's names, newest first.
 * - system admin: every claim (`?status=pending` to review the queue);
 * - owner ("admin" role): only the claims they submitted (`?propertyId=` narrows it),
 *   so the property page can show "Claim pending";
 * - anyone else: 403.
 * Read-only; decisions go through PATCH /api/v1/admin/property-claims/[claimId].
 */
import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { PROPERTY_CLAIM_STATUSES } from "@/lib/domain-enums";
import { connectToDatabase } from "@/lib/mongoose";
import { Property } from "@/models/Property";
import { PropertyClaim } from "@/models/PropertyClaim";
import { User } from "@/models/User";

interface ClaimRow {
  _id: unknown;
  propertyId: string;
  claimantUserId: string;
  evidence?: string;
  status: string;
  decisionNote?: string;
  reviewedAt?: Date | null;
  createdAt?: Date;
}

export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectToDatabase();
  const user = await User.findById(auth.userId).select("role isActive").lean<{
    role?: string;
    isActive?: boolean;
  } | null>();
  if (!user?.isActive) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "system-admin" && user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const params = request.nextUrl.searchParams;
  const status = params.get("status");
  if (status && !(PROPERTY_CLAIM_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: "Invalid claim status" }, { status: 400 });
  }
  const propertyId = params.get("propertyId");
  if (propertyId && !isValidObjectId(propertyId)) {
    return NextResponse.json({ error: "Invalid property id" }, { status: 400 });
  }

  const filter: Record<string, unknown> = {};
  if (user.role === "admin") filter.claimantUserId = auth.userId;
  if (status) filter.status = status;
  if (propertyId) filter.propertyId = propertyId;

  const rows = (await PropertyClaim.find(filter)
    .sort({ createdAt: -1 })
    .limit(200)
    .lean()) as unknown as ClaimRow[];

  const [properties, claimants] = await Promise.all([
    Property.find({ _id: { $in: [...new Set(rows.map((r) => r.propertyId))] } })
      .select("title location ownerId")
      .lean<{ _id: unknown; title?: string; location?: string; ownerId?: string }[]>(),
    User.find({ _id: { $in: [...new Set(rows.map((r) => r.claimantUserId))] } })
      .select("name email")
      .lean<{ _id: unknown; name?: string; email?: string }[]>(),
  ]);
  const propertyById = new Map(properties.map((p) => [String(p._id), p]));
  const claimantById = new Map(claimants.map((c) => [String(c._id), c]));
  // The current owner's name helps the reviewer decide; only the system admin sees it.
  const ownerIds = [...new Set(properties.map((p) => p.ownerId).filter(Boolean))] as string[];
  const owners =
    user.role === "system-admin" && ownerIds.length
      ? await User.find({ _id: { $in: ownerIds } })
          .select("name")
          .lean<{ _id: unknown; name?: string }[]>()
      : [];
  const ownerById = new Map(owners.map((o) => [String(o._id), o.name?.trim() || ""]));

  return NextResponse.json({
    data: rows.map((r) => {
      const property = propertyById.get(r.propertyId);
      const claimant = claimantById.get(r.claimantUserId);
      return {
        id: String(r._id),
        propertyId: r.propertyId,
        propertyTitle: property?.title?.trim() || "Removed property",
        propertyLocation: property?.location ?? "",
        ...(user.role === "system-admin"
          ? {
              claimantName: claimant?.name?.trim() || "Unknown account",
              claimantEmail: claimant?.email ?? "",
              currentOwnerName: property?.ownerId ? ownerById.get(property.ownerId) || "" : "",
            }
          : {}),
        evidence: r.evidence ?? "",
        status: r.status,
        decisionNote: r.decisionNote ?? "",
        reviewedAt: r.reviewedAt ?? null,
        createdAt: r.createdAt ?? null,
      };
    }),
  });
}
