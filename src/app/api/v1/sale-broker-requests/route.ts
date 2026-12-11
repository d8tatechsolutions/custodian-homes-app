import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { currencyOf } from "@/lib/currency";
import { publicErrorMessage } from "@/lib/public-error";
import { guardWrite, requireVerifiedBroker, saleActor } from "@/lib/sale-access";
import {
  latestOffer,
  placeSaleRequest,
  type SaleRequestDoc,
  SaleRequestError,
} from "@/lib/sale-requests";
import { saleRate } from "@/lib/sales";
import { BrokerProfile } from "@/models/BrokerProfile";
import { SaleBrokerRequest } from "@/models/SaleBrokerRequest";
import { SaleListing } from "@/models/SaleListing";
import { User } from "@/models/User";

/**
 * Broker requests to help sell owners' homes. Owners see requests on their
 * homes (with the broker's name and agency); brokers see their own.
 */
export async function GET(request: NextRequest) {
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  let filter: Record<string, unknown>;
  if (actor.role === "admin") filter = { ownerId: actor.userId };
  else if (actor.role === "broker") filter = { brokerUserId: actor.userId };
  else if (actor.role === "system-admin") filter = {};
  else return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const rows = (await SaleBrokerRequest.find(filter)
    .sort({ updatedAt: -1 })
    .limit(200)
    .lean()) as SaleRequestDoc[];
  const listingIds = [...new Set(rows.map((r) => r.saleListingId))];
  const brokerIds = [...new Set(rows.map((r) => r.brokerUserId))];
  const [listings, users, profiles] = await Promise.all([
    SaleListing.find({ _id: { $in: listingIds } })
      .select("title area county price currency status")
      .lean() as Promise<
      {
        _id: unknown;
        title?: string;
        area?: string;
        county?: string;
        price?: number;
        status?: string;
      }[]
    >,
    User.find({ _id: { $in: brokerIds } })
      .select("name")
      .lean() as Promise<{ _id: unknown; name?: string }[]>,
    BrokerProfile.find({ userId: { $in: brokerIds } })
      .select("userId agencyName")
      .lean() as Promise<{ userId: string; agencyName?: string }[]>,
  ]);
  const listingById = new Map(listings.map((l) => [String(l._id), l]));
  const nameById = new Map(users.map((u) => [String(u._id), u.name ?? ""]));
  const agencyById = new Map(profiles.map((p) => [p.userId, p.agencyName ?? ""]));
  return NextResponse.json({
    data: rows.map((r) => {
      const listing = listingById.get(r.saleListingId);
      return {
        _id: String(r._id),
        saleListingId: r.saleListingId,
        status: r.status,
        offers: r.offers.map((o) => ({
          by: o.by,
          rateBps: o.rateBps,
          message: o.message ?? "",
          at: o.at ?? null,
        })),
        rateBps: latestOffer(r)?.rateBps ?? 0,
        lastBy: latestOffer(r)?.by ?? "broker",
        decisionNote: r.decisionNote ?? "",
        expiresAt: r.expiresAt,
        createdAt: r.createdAt ?? null,
        listing: {
          title: listing?.title ?? "",
          area: listing?.area ?? "",
          county: listing?.county ?? "",
          price: listing?.price ?? 0,
          currency: currencyOf((listing as { currency?: string } | undefined)?.currency),
          status: listing?.status ?? "",
        },
        // Owners decide on the broker, so they see who it is; brokers see themselves.
        broker: {
          name: nameById.get(r.brokerUserId) ?? "",
          agency: agencyById.get(r.brokerUserId) ?? "",
        },
      };
    }),
  });
}

const placeInput = z.object({
  saleListingId: z.string().trim().min(1).max(64),
  rateBps: saleRate,
  message: z.string().trim().max(1000).optional().default(""),
});

/** A verified broker asks to help sell a home, proposing a % of the sale price. */
export async function POST(request: NextRequest) {
  const guard = await guardWrite(request, 10);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = await requireVerifiedBroker(actor);
  if (denied) return denied;
  const parsed = placeInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the request" },
      { status: 400 },
    );
  }
  try {
    const doc = await placeSaleRequest({ brokerUserId: actor.userId, ...parsed.data });
    return NextResponse.json(
      { data: { _id: String(doc._id), status: doc.status } },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof SaleRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: publicErrorMessage(error, "Could not send the request") },
      { status: 500 },
    );
  }
}
