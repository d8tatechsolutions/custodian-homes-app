import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import {
  type BrokerListingDoc,
  expiryFromNow,
  toPrivateBrokerListing,
} from "@/lib/broker-listings";
import { notifyBrokerListingReviewed } from "@/lib/broker-notify";
import { settlePhotoFlags } from "@/lib/listing-check";
import { checkSameOrigin } from "@/lib/rate-limit";
import { requireSystemAdmin } from "@/lib/system-admin-guard";
import { BrokerListing } from "@/models/BrokerListing";

const input = z.object({
  decision: z.enum(["approve", "reject", "take_down"]),
  note: z.string().trim().max(1000).optional().default(""),
});

/**
 * System admin decides on a listing the automatic check sent to a person:
 * approve (live for 60 days) or reject (with a reason the broker sees). A
 * live listing can also be taken down (with a reason). After a rejection or
 * take-down, the broker's next submission comes back to a person.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const originError = checkSameOrigin(request);
  if (originError) return originError;
  const actor = await requireSystemAdmin(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await context.params;
  if (!isValidObjectId(id))
    return NextResponse.json({ error: "Invalid listing id" }, { status: 400 });

  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
  const { decision, note } = parsed.data;
  if (decision !== "approve" && !note) {
    return NextResponse.json({ error: "Tell the broker why" }, { status: 400 });
  }

  const now = new Date();
  const approve = decision === "approve";
  const res = await BrokerListing.updateOne(
    { _id: id, status: decision === "take_down" ? "approved" : "submitted" },
    {
      $set: approve
        ? {
            status: "approved",
            reviewedByUserId: actor.userId,
            reviewedAt: now,
            reviewNote: note,
            approvedAt: now,
            expiresAt: expiryFromNow(now),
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
  if (approve) await settlePhotoFlags(`bl:${id}`, actor.userId);
  await writeAuditEvent({
    actor: { userId: actor.userId, role: "system-admin" },
    action: approve
      ? "broker_listing.approved"
      : decision === "take_down"
        ? "broker_listing.taken_down"
        : "broker_listing.rejected",
    entityType: "broker_listing",
    entityId: id,
    after: { note },
  });
  const fresh = (await BrokerListing.findById(id).lean()) as BrokerListingDoc;
  await notifyBrokerListingReviewed(fresh, { takenDown: decision === "take_down" });
  return NextResponse.json({ data: toPrivateBrokerListing(fresh) });
}
