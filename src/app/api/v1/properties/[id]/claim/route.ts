/**
 * Property claim routes — Phase 2 Canonical Inventory
 *
 * POST /api/v1/properties/[id]/claim
 *   Admin submits a claim asserting authority over an existing property.
 *   Creates a `PropertyClaim` with status "pending" for system-admin review.
 *
 * GET /api/v1/properties/[id]/claim
 *   System-admin lists all claims for a property.
 */

import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { createPropertyClaim } from "@/lib/property-identity";
import { rateLimit } from "@/lib/rate-limit";
import { Property } from "@/models/Property";
import { PropertyClaim } from "@/models/PropertyClaim";
import { User } from "@/models/User";

const claimInput = z.object({
  evidence: z.string().trim().min(1, "evidence is required").max(2000),
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 5 });
  if (limit instanceof NextResponse) return limit;
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid property id" }, { status: 400 });
  }

  await connectToDatabase();

  const authUser = await authenticateSession(request);
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await User.findById(authUser.userId).select("role isActive").lean();
  if (!user?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Only admins may submit property claims.
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const property = await Property.findOne({ _id: id, deletedAt: null })
    .select("_id title ownerId")
    .lean<{ _id: unknown; title?: string; ownerId?: string } | null>();
  if (!property) {
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  }
  if (property.ownerId === authUser.userId) {
    return NextResponse.json({ error: "You already own this property" }, { status: 409 });
  }

  const body = await readJsonBody(request);
  const parsed = claimInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  // Prevent duplicate pending/approved claims from the same user for this property.
  const existingClaim = await PropertyClaim.findOne({
    propertyId: id,
    claimantUserId: authUser.userId,
    status: { $in: ["pending", "approved"] },
  })
    .select("_id status")
    .lean();

  if (existingClaim) {
    return NextResponse.json(
      { error: "You already have an active claim for this property" },
      { status: 409 },
    );
  }

  const claim = await createPropertyClaim(authUser.userId, id, parsed.data.evidence);

  // Tell the system admins there is a claim to review (best-effort; never fails the claim).
  let reviewers: { _id: unknown }[] = [];
  try {
    reviewers = await User.find({ role: "system-admin", isActive: true })
      .select("_id")
      .lean<{ _id: unknown }[]>();
  } catch {
    reviewers = [];
  }
  const title = property.title?.trim() || "a property";
  await Promise.all(
    reviewers.map((r) =>
      notifyUser(String(r._id), {
        type: "property:claim-submitted",
        title: "A property claim to review",
        body: `An owner says ${title} is theirs.`,
        localize: (t) => ({
          title: t("A property claim to review"),
          body: t("An owner says {title} is theirs.", { title }),
        }),
        link: "/dashboard/system-admin/claims",
        data: { eventId: `claim:${String((claim as { _id?: unknown })?._id ?? id)}:submitted` },
      }),
    ),
  );

  return NextResponse.json({ data: claim }, { status: 201 });
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid property id" }, { status: 400 });
  }

  await connectToDatabase();

  const authUser = await authenticateSession(request);
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await User.findById(authUser.userId).select("role isActive").lean();
  if (!user?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Only system-admins may list all claims.
  if (user.role !== "system-admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const status = request.nextUrl.searchParams.get("status");
  const filter: Record<string, unknown> = { propertyId: id };
  if (status) filter.status = status;

  const claims = await PropertyClaim.find(filter).sort({ createdAt: -1 }).lean();

  return NextResponse.json({ data: claims });
}
