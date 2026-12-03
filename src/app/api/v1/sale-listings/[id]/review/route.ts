import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordAudit } from "@/lib/audit-records";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { settlePhotoFlags } from "@/lib/listing-check";
import { connectToDatabase } from "@/lib/mongoose";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { notifySaleReviewed } from "@/lib/sale-notify";
import { type SaleListingDoc, saleExpiryFromNow, toOwnerSaleListing } from "@/lib/sales";
import { requireSystemAdmin } from "@/lib/system-admin-guard";
import { SaleListing } from "@/models/SaleListing";

const input = z.object({
  decision: z.enum(["approve", "reject", "take_down"]),
  note: z.string().trim().max(1000).optional().default(""),
});

/**
 * System admin decides on a home for sale the automatic check sent to a
 * person: approve (live for 60 days) or reject (with a reason the owner sees).
 * A live listing can also be taken down (with a reason). After a rejection or
 * take-down, the owner's next submission comes back to a person.
 */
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
  const { decision, note } = parsed.data;
  if (decision !== "approve" && !note) {
    return NextResponse.json({ error: "Tell the owner why" }, { status: 400 });
  }
  await connectToDatabase();
  const now = new Date();
  const approve = decision === "approve";
  const res = await SaleListing.updateOne(
    { _id: id, status: decision === "take_down" ? "approved" : "submitted" },
    {
      $set: approve
        ? {
            status: "approved",
            reviewedByUserId: actor.userId,
            reviewedAt: now,
            reviewNote: note,
            approvedAt: now,
            expiresAt: saleExpiryFromNow(now),
            checkReasons: [],
            duplicateFlags: 0,
            reviewHold: false,
          }
        : {
            status: "rejected",
            reviewedByUserId: actor.userId,
            reviewedAt: now,
            reviewNote: note,
            approvedAt: null,
            expiresAt: null,
            reviewHold: true,
          },
    },
  );
  if (res.modifiedCount === 0) {
    return NextResponse.json(
      {
        error:
          decision === "take_down"
            ? "This listing is not live"
            : "This listing is not waiting for review",
      },
      { status: 409 },
    );
  }
  if (approve) await settlePhotoFlags(`sl:${id}`, actor.userId);
  const fresh = (await SaleListing.findById(id).lean()) as SaleListingDoc;
  await recordAudit({
    actor: { userId: actor.userId, role: "system-admin" },
    action: approve
      ? "sale_listing.approved"
      : decision === "take_down"
        ? "sale_listing.taken_down"
        : "sale_listing.rejected",
    entityType: "sale_listing",
    entityId: id,
    scope: { propertyId: fresh.propertyId, unitId: fresh.unitId },
    after: { note },
  });
  await notifySaleReviewed(fresh, { takenDown: decision === "take_down" });
  return NextResponse.json({ data: toOwnerSaleListing(fresh) });
}
