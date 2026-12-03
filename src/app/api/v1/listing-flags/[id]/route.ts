import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import type { BrokerListingDoc } from "@/lib/broker-listings";
import { notifyBrokerListingReviewed } from "@/lib/broker-notify";
import { decideListing, notifyPropertyDecision } from "@/lib/property-publish";
import { checkSameOrigin } from "@/lib/rate-limit";
import { notifySaleReviewed } from "@/lib/sale-notify";
import type { SaleListingDoc } from "@/lib/sales";
import { requireSystemAdmin } from "@/lib/system-admin-guard";
import { BrokerListing } from "@/models/BrokerListing";
import { Listing } from "@/models/Listing";
import { ListingFlag } from "@/models/ListingFlag";
import { Property } from "@/models/Property";
import { SaleListing } from "@/models/SaleListing";

const input = z.object({
  action: z.enum(["dismiss", "take_down"]),
  note: z.string().trim().max(1000).optional().default(""),
});

/**
 * Takes the flagged listing down. Rental listings are withdrawn; brokers'
 * listings and homes for sale become "not approved" with the reason (their
 * next submission comes back to a person); a property leaves Find a Home.
 */
async function takeDown(listingKey: string, note: string, adminId: string): Promise<void> {
  const [prefix, id] = listingKey.includes(":") ? listingKey.split(":") : ["", listingKey];
  if (!isValidObjectId(id)) return;
  const now = new Date();
  const rejected = {
    status: "rejected",
    reviewedByUserId: adminId,
    reviewedAt: now,
    reviewNote: note,
    approvedAt: null,
    expiresAt: null,
    reviewHold: true,
  };
  if (prefix === "bl") {
    const res = await BrokerListing.updateOne(
      { _id: id, status: { $in: ["submitted", "approved"] } },
      { $set: rejected },
    );
    const fresh = res.modifiedCount ? await BrokerListing.findById(id).lean() : null;
    if (fresh) await notifyBrokerListingReviewed(fresh as BrokerListingDoc, { takenDown: true });
  } else if (prefix === "sl") {
    const res = await SaleListing.updateOne(
      { _id: id, status: { $in: ["submitted", "approved"] } },
      { $set: rejected },
    );
    const fresh = res.modifiedCount ? await SaleListing.findById(id).lean() : null;
    if (fresh) await notifySaleReviewed(fresh as SaleListingDoc, { takenDown: true });
  } else if (prefix === "p") {
    const done =
      (await decideListing(id, "take_down", note, adminId)) ||
      (await decideListing(id, "reject", note, adminId));
    if (done) {
      const property = (await Property.findById(id).select("ownerId title").lean()) as {
        _id: unknown;
        ownerId?: string;
        title: string;
      } | null;
      if (property) await notifyPropertyDecision(property, "take_down", note);
    }
  } else {
    await Listing.updateOne({ _id: id }, { $set: { state: "withdrawn" } });
  }
}

/**
 * Resolves a duplicate-photo flag: dismiss (genuine), or take the flagged
 * listing down (no longer shown to the public).
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const originError = checkSameOrigin(request);
  if (originError) return originError;
  const actor = await requireSystemAdmin(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await context.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Invalid flag id" }, { status: 400 });

  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if (parsed.data.action === "take_down" && !parsed.data.note) {
    return NextResponse.json(
      { error: "Add a reason for taking the listing down" },
      { status: 400 },
    );
  }

  const flag = (await ListingFlag.findOne({ _id: id, status: "open" }).lean()) as {
    listingId: string;
    propertyId: string;
  } | null;
  if (!flag)
    return NextResponse.json({ error: "Flag not found or already resolved" }, { status: 404 });

  if (parsed.data.action === "take_down") {
    await takeDown(flag.listingId, parsed.data.note, actor.userId);
  }
  await ListingFlag.updateOne(
    { _id: id, status: "open" },
    {
      $set: {
        status: parsed.data.action === "dismiss" ? "dismissed" : "actioned",
        resolvedByUserId: actor.userId,
        resolvedAt: new Date(),
        note: parsed.data.note,
      },
    },
  );
  await writeAuditEvent({
    actor: { userId: actor.userId, role: "system-admin" },
    action: parsed.data.action === "dismiss" ? "listing.flag_dismissed" : "listing.taken_down",
    entityType: "listing",
    entityId: flag.listingId,
    scope: { propertyId: flag.propertyId },
    after: { flagId: id, note: parsed.data.note },
  });
  return NextResponse.json({ data: { id } });
}
