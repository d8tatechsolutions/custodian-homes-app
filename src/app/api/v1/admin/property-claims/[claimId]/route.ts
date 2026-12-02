/**
 * System-admin property claim review — Phase 2 Canonical Inventory
 *
 * PATCH /api/v1/admin/property-claims/[claimId]
 *   System-admin approves or rejects a pending property claim.
 *
 *   On approval:
 *   - Sets claim status → "approved"
 *   - Creates a property-scoped ManagementAssignment for the claimant
 *
 *   On rejection:
 *   - Sets claim status → "rejected"
 *   - No assignment created
 */

import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordAudit } from "@/lib/audit-records";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { rateLimit } from "@/lib/rate-limit";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { Property } from "@/models/Property";
import { PropertyClaim } from "@/models/PropertyClaim";
import { User } from "@/models/User";

/** Full permission set granted to an admin whose claim is approved. */
const CLAIM_APPROVED_PERMISSIONS = [
  "property:read",
  "property:claim",
  "property:edit",
  "unit:read",
  "unit:manage",
  "custodian:manage",
  "tenant:manage",
  "move-request:create",
  "move-request:manage",
  "application:manage",
  "lease:manage",
  "invoice:read",
  "invoice:manage",
  "invoice:mark-paid",
  "invoice:generate",
  "lead:manage",
  "lead:read",
  "notification:read-own",
  "notification:manage",
  "settings:read",
  "settings:write",
  "complaint:read-own",
  "complaint:create",
  "complaint:manage",
  "chat:read-own",
  "chat:send",
  "chat:manage",
  "announcement:read",
  "announcement:manage",
  "document:read-own",
  "document:manage",
  "assignment:read",
  "assignment:grant",
  "assignment:revoke",
  "ownership:read",
  "audit:read",
];

const reviewInput = z.object({
  decision: z.enum(["approved", "rejected"]),
  decisionNote: z.string().trim().max(500).optional().default(""),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ claimId?: string; id?: string }> },
) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;
  const params = await context.params;
  const claimId = params.claimId ?? params.id ?? "";
  if (!isValidObjectId(claimId)) {
    return NextResponse.json({ error: "Invalid claim id" }, { status: 400 });
  }

  await connectToDatabase();

  const authUser = await authenticateSession(request);
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const reviewer = await User.findById(authUser.userId).select("role isActive").lean();
  if (!reviewer?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (reviewer.role !== "system-admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const claim = await PropertyClaim.findById(claimId);
  if (!claim) {
    return NextResponse.json({ error: "Claim not found" }, { status: 404 });
  }

  if (claim.status !== "pending") {
    return NextResponse.json({ error: `Claim is already ${claim.status}` }, { status: 409 });
  }

  const body = await readJsonBody(request);
  const parsed = reviewInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const now = new Date();
  claim.status = parsed.data.decision;
  claim.reviewedByUserId = authUser.userId;
  claim.reviewedAt = now;
  claim.decisionNote = parsed.data.decisionNote;
  await claim.save();

  if (parsed.data.decision === "approved") {
    // Create a property-scoped ManagementAssignment for the claimant.
    // Use upsert so a repeated approval is idempotent.
    await ManagementAssignment.findOneAndUpdate(
      {
        principalUserId: claim.claimantUserId,
        accessRole: "admin",
        scopeType: "property",
        propertyId: claim.propertyId,
        blockId: "",
        unitId: "",
        status: "active",
      },
      {
        $setOnInsert: {
          principalUserId: claim.claimantUserId,
          accessRole: "admin",
          scopeType: "property",
          propertyId: claim.propertyId,
          blockId: "",
          unitId: "",
          permissions: CLAIM_APPROVED_PERMISSIONS,
          status: "active",
          grantedByUserId: authUser.userId,
          grantedAt: now,
          source: "claim",
        },
      },
      { upsert: true, returnDocument: "after" },
    );
  }

  // Best-effort: neither the audit entry nor the notice can fail the decision.
  await recordAudit({
    actor: { userId: authUser.userId, role: "system-admin" },
    action: `property.claim-${parsed.data.decision}`,
    entityType: "property-claim",
    entityId: claimId,
    scope: { propertyId: claim.propertyId },
    after: { status: claim.status, decisionNote: claim.decisionNote },
  });
  const property = await Property.findById(claim.propertyId)
    .select("title")
    .lean<{ title?: string } | null>();
  const title = property?.title?.trim() || "the property";
  const approved = parsed.data.decision === "approved";
  await notifyUser(claim.claimantUserId, {
    type: "property:claim-decided",
    title: approved ? "Property claim approved" : "Property claim not approved",
    body: approved
      ? `You can now manage ${title}.${claim.decisionNote ? ` Note: ${claim.decisionNote}` : ""}`
      : `Your claim on ${title} was not approved.${claim.decisionNote ? ` Reason: ${claim.decisionNote}` : ""}`,
    link: approved ? "/dashboard/admin/portfolio" : `/properties/${claim.propertyId}`,
    localize: (t) => ({
      title: t(approved ? "Property claim approved" : "Property claim not approved"),
      body: approved
        ? `${t("You can now manage {title}.", { title })}${claim.decisionNote ? ` ${t("Note:")} ${claim.decisionNote}` : ""}`
        : `${t("Your claim on {title} was not approved.", { title })}${claim.decisionNote ? ` ${t("Reason:")} ${claim.decisionNote}` : ""}`,
    }),
    data: { eventId: `claim:${claimId}:${parsed.data.decision}` },
  });

  return NextResponse.json({ data: claim });
}
