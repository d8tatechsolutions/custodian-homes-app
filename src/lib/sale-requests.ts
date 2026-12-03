import { isValidObjectId } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { notifySaleRequestEvent, type SaleRequestEvent } from "@/lib/sale-notify";
import {
  isSaleLive,
  newSaleShareCode,
  type SaleListingDoc,
  saleRequestExpiryFromNow,
} from "@/lib/sales";
import { BrokerProfile } from "@/models/BrokerProfile";
import {
  OPEN_SALE_REQUEST_STATUSES,
  SaleBrokerRequest,
  type SaleRequestStatus,
} from "@/models/SaleBrokerRequest";
import { SaleListing } from "@/models/SaleListing";
import { User } from "@/models/User";

/**
 * Brokers helping owners sell (client decision 2026-12-02: "like rentals").
 * A broker proposes a percentage of the final sale price; the owner accepts,
 * rejects or counters; the broker answers a counter. One broker per sale
 * listing: accepting only succeeds while `SaleListing.broker` is empty.
 */

export class SaleRequestError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

export const ANOTHER_SALE_BROKER = "Another broker is already selling this home";

interface Offer {
  by: "broker" | "owner";
  byUserId: string;
  rateBps: number;
  message?: string;
  at?: Date;
}

export interface SaleRequestDoc {
  _id: unknown;
  saleListingId: string;
  ownerId: string;
  brokerUserId: string;
  offers: Offer[];
  status: SaleRequestStatus;
  decidedByUserId?: string;
  decidedAt?: Date | null;
  decisionNote?: string;
  expiresAt: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export function latestOffer(doc: Pick<SaleRequestDoc, "offers">): Offer | undefined {
  return doc.offers[doc.offers.length - 1];
}

/** Agency name, else the broker's name. */
export async function brokerDisplayName(userId: string): Promise<string> {
  const [profile, user] = await Promise.all([
    BrokerProfile.findOne({ userId }).select("agencyName").lean() as Promise<{
      agencyName?: string;
    } | null>,
    User.findById(userId).select("name").lean() as Promise<{ name?: string } | null>,
  ]);
  return profile?.agencyName || user?.name || "";
}

async function tell(event: SaleRequestEvent, req: SaleRequestDoc, title: string, note?: string) {
  await notifySaleRequestEvent({
    event,
    requestId: String(req._id),
    ownerId: req.ownerId,
    brokerUserId: req.brokerUserId,
    brokerName: await brokerDisplayName(req.brokerUserId),
    title,
    rateBps: latestOffer(req)?.rateBps ?? 0,
    note,
  });
}

async function loadListing(id: string): Promise<SaleListingDoc> {
  if (!isValidObjectId(id)) throw new SaleRequestError("Home not found", 404);
  const listing = (await SaleListing.findById(id).lean()) as SaleListingDoc | null;
  if (!listing) throw new SaleRequestError("Home not found", 404);
  return listing;
}

/** A verified broker asks to sell a live sale listing that has no broker yet. */
export async function placeSaleRequest(input: {
  brokerUserId: string;
  saleListingId: string;
  rateBps: number;
  message?: string;
}): Promise<SaleRequestDoc> {
  const listing = await loadListing(input.saleListingId);
  if (!isSaleLive(listing)) throw new SaleRequestError("This home is not on the Marketplace now");
  if (listing.broker?.userId) throw new SaleRequestError(ANOTHER_SALE_BROKER);
  if (listing.ownerId === input.brokerUserId) {
    throw new SaleRequestError("You can't ask to sell your own home", 403);
  }
  let created: { toObject: () => unknown };
  try {
    created = await SaleBrokerRequest.create({
      saleListingId: input.saleListingId,
      ownerId: listing.ownerId,
      brokerUserId: input.brokerUserId,
      offers: [
        {
          by: "broker",
          byUserId: input.brokerUserId,
          rateBps: input.rateBps,
          message: input.message ?? "",
        },
      ],
      expiresAt: saleRequestExpiryFromNow(),
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      throw new SaleRequestError("You already have a request open for this home");
    }
    throw error;
  }
  const doc = created.toObject() as SaleRequestDoc;
  await recordAudit({
    actor: { userId: input.brokerUserId, role: "broker" },
    action: "sale_request.placed",
    entityType: "sale_listing",
    entityId: input.saleListingId,
    scope: { propertyId: listing.propertyId, unitId: listing.unitId },
    after: { rateBps: input.rateBps },
  });
  await tell("placed", doc, listing.title);
  return doc;
}

/**
 * Makes the broker the one broker of the sale listing. Atomic: only while no
 * broker is set and the listing is still open, so two acceptances can't both win.
 */
async function appoint(
  req: SaleRequestDoc,
  rateBps: number,
  actorUserId: string,
  actorRole: string,
) {
  const listing = await loadListing(req.saleListingId);
  const now = new Date();
  const res = await SaleListing.updateOne(
    {
      _id: req.saleListingId,
      "broker.userId": "",
      status: { $in: ["approved", "expired", "draft", "submitted"] },
    },
    {
      $set: {
        broker: {
          userId: req.brokerUserId,
          rateBps,
          shareCode: newSaleShareCode(),
          requestId: String(req._id),
          approvedAt: now,
        },
      },
    },
  );
  if (res.modifiedCount === 0) throw new SaleRequestError(ANOTHER_SALE_BROKER);
  await SaleBrokerRequest.updateOne(
    { _id: req._id },
    { $set: { status: "accepted", decidedByUserId: actorUserId, decidedAt: now } },
  );
  // Everyone else waiting on this home is told it went to another broker.
  const others = (await SaleBrokerRequest.find({
    saleListingId: req.saleListingId,
    _id: { $ne: req._id },
    status: { $in: [...OPEN_SALE_REQUEST_STATUSES] },
  }).lean()) as SaleRequestDoc[];
  if (others.length > 0) {
    await SaleBrokerRequest.updateMany(
      { _id: { $in: others.map((o) => o._id) } },
      { $set: { status: "rejected", decidedAt: now, decisionNote: ANOTHER_SALE_BROKER } },
    );
    for (const other of others) await tell("rejected", other, listing.title, ANOTHER_SALE_BROKER);
  }
  await recordAudit({
    actor: { userId: actorUserId, role: actorRole },
    action: "sale_listing.broker_appointed",
    entityType: "sale_listing",
    entityId: req.saleListingId,
    scope: { propertyId: listing.propertyId, unitId: listing.unitId },
    after: { brokerUserId: req.brokerUserId, rateBps },
  });
  return listing;
}

export type OwnerAnswer =
  | { action: "accept" }
  | { action: "reject"; note?: string }
  | { action: "counter"; rateBps: number; note?: string };

/** The owner answers a pending request. */
export async function ownerRespond(
  requestId: string,
  ownerId: string,
  answer: OwnerAnswer,
): Promise<SaleRequestDoc> {
  const req = await loadRequest(requestId);
  if (req.ownerId !== ownerId) throw new SaleRequestError("Request not found", 404);
  if (req.status !== "pending") throw new SaleRequestError("This request is not waiting for you");
  const listing = await loadListing(req.saleListingId);
  const now = new Date();
  if (answer.action === "accept") {
    await appoint(req, latestOffer(req)?.rateBps ?? 0, ownerId, "admin");
    const fresh = await loadRequest(requestId);
    await tell("accepted", fresh, listing.title);
    return fresh;
  }
  if (answer.action === "reject") {
    await SaleBrokerRequest.updateOne(
      { _id: requestId, status: "pending" },
      {
        $set: {
          status: "rejected",
          decidedByUserId: ownerId,
          decidedAt: now,
          decisionNote: answer.note ?? "",
        },
      },
    );
    const fresh = await loadRequest(requestId);
    await tell("rejected", fresh, listing.title, answer.note);
    return fresh;
  }
  if (listing.broker?.userId) throw new SaleRequestError(ANOTHER_SALE_BROKER);
  await SaleBrokerRequest.updateOne(
    { _id: requestId, status: "pending" },
    {
      $set: { status: "countered", expiresAt: saleRequestExpiryFromNow(now) },
      $push: {
        offers: {
          by: "owner",
          byUserId: ownerId,
          rateBps: answer.rateBps,
          message: answer.note ?? "",
          at: now,
        },
      },
    },
  );
  const fresh = await loadRequest(requestId);
  await tell("countered", fresh, listing.title);
  return fresh;
}

/** The broker answers the owner's counter, or withdraws an open request. */
export async function brokerRespond(
  requestId: string,
  brokerUserId: string,
  action: "accept" | "decline" | "withdraw",
): Promise<SaleRequestDoc> {
  const req = await loadRequest(requestId);
  if (req.brokerUserId !== brokerUserId) throw new SaleRequestError("Request not found", 404);
  const listing = await loadListing(req.saleListingId);
  const now = new Date();
  if (action === "withdraw") {
    if (!OPEN_SALE_REQUEST_STATUSES.includes(req.status)) {
      throw new SaleRequestError("This request is already closed");
    }
    await SaleBrokerRequest.updateOne(
      { _id: requestId, status: { $in: [...OPEN_SALE_REQUEST_STATUSES] } },
      { $set: { status: "withdrawn", decidedByUserId: brokerUserId, decidedAt: now } },
    );
    const fresh = await loadRequest(requestId);
    await tell("withdrawn", fresh, listing.title);
    return fresh;
  }
  if (req.status !== "countered") throw new SaleRequestError("There is no counter-offer to answer");
  if (action === "accept") {
    await appoint(req, latestOffer(req)?.rateBps ?? 0, brokerUserId, "broker");
    const fresh = await loadRequest(requestId);
    await tell("counter-accepted", fresh, listing.title);
    return fresh;
  }
  await SaleBrokerRequest.updateOne(
    { _id: requestId, status: "countered" },
    {
      $set: {
        status: "rejected",
        decidedByUserId: brokerUserId,
        decidedAt: now,
        decisionNote: "Declined by the broker",
      },
    },
  );
  const fresh = await loadRequest(requestId);
  await tell("counter-declined", fresh, listing.title);
  return fresh;
}

async function loadRequest(id: string): Promise<SaleRequestDoc> {
  if (!isValidObjectId(id)) throw new SaleRequestError("Request not found", 404);
  const doc = (await SaleBrokerRequest.findById(id).lean()) as SaleRequestDoc | null;
  if (!doc) throw new SaleRequestError("Request not found", 404);
  return doc;
}

/** Daily: open requests past their date lapse. */
export async function expireSaleRequests(now = new Date()) {
  const res = await SaleBrokerRequest.updateMany(
    { status: { $in: [...OPEN_SALE_REQUEST_STATUSES] }, expiresAt: { $lte: now } },
    { $set: { status: "expired" } },
  );
  return { expired: res.modifiedCount ?? 0 };
}
