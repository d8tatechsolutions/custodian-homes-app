import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordAudit } from "@/lib/audit-records";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { connectToDatabase } from "@/lib/mongoose";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { notifySaleReviewed } from "@/lib/sale-notify";
import { type SaleListingDoc, saleExpiryFromNow, toOwnerSaleListing } from "@/lib/sales";
import { requireSystemAdmin } from "@/lib/system-admin-guard";
import { SaleListing } from "@/models/SaleListing";

const input = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(1000).optional().default(""),
});

/** System admin approves (live for 60 days) or rejects (with a reason the owner sees). */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isBrokerBidsEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 60 });
  if (limited instanceof NextResponse) return limited;
  const originError = checkSameOrigin(request);
  if (originError) return originError;
  const actor = await requireSystemAdmin(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid listing id" }, { status: 400 });
  }
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
  if (parsed.data.decision === "reject" && !parsed.data.note) {
    return NextResponse.json({ error: "Tell the owner why it was not approved" }, { status: 400 });
  }
  await connectToDatabase();
  const now = new Date();
  const approve = parsed.data.decision === "approve";
  const res = await SaleListing.updateOne(
    { _id: id, status: "submitted" },
    {
      $set: {
        status: approve ? "approved" : "rejected",
        reviewedByUserId: actor.userId,
        reviewedAt: now,
        reviewNote: parsed.data.note,
        approvedAt: approve ? now : null,
        expiresAt: approve ? saleExpiryFromNow(now) : null,
      },
    },
  );
  if (res.modifiedCount === 0) {
    return NextResponse.json({ error: "This listing is not waiting for review" }, { status: 409 });
  }
  const fresh = (await SaleListing.findById(id).lean()) as SaleListingDoc;
  await recordAudit({
    actor: { userId: actor.userId, role: "system-admin" },
    action: approve ? "sale_listing.approved" : "sale_listing.rejected",
    entityType: "sale_listing",
    entityId: id,
    scope: { propertyId: fresh.propertyId, unitId: fresh.unitId },
    after: { note: parsed.data.note },
  });
  await notifySaleReviewed(fresh);
  return NextResponse.json({ data: toOwnerSaleListing(fresh) });
}
