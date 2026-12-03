import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { saleActor } from "@/lib/sale-access";
import { SaleEnquiry } from "@/models/SaleEnquiry";
import { SaleListing } from "@/models/SaleListing";

interface EnquiryRow {
  _id: unknown;
  saleListingId: string;
  brokerUserId?: string;
  name: string;
  phone: string;
  email?: string;
  message?: string;
  status: string;
  createdAt?: Date;
}

/**
 * Buyer enquiries. The owner sees every enquiry on their homes; a broker sees
 * only the buyers they brought (through their share link).
 */
export async function GET(request: NextRequest) {
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  let filter: Record<string, unknown>;
  if (actor.role === "admin") filter = { ownerId: actor.userId };
  else if (actor.role === "broker") filter = { brokerUserId: actor.userId };
  else return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const rows = (await SaleEnquiry.find(filter)
    .sort({ createdAt: -1 })
    .limit(300)
    .lean()) as EnquiryRow[];
  const listings = (await SaleListing.find({
    _id: { $in: [...new Set(rows.map((r) => r.saleListingId))] },
  })
    .select("title")
    .lean()) as { _id: unknown; title?: string }[];
  const titleById = new Map(listings.map((l) => [String(l._id), l.title ?? ""]));
  return NextResponse.json({
    data: rows.map((r) => ({
      _id: String(r._id),
      saleListingId: r.saleListingId,
      title: titleById.get(r.saleListingId) ?? "",
      viaBroker: Boolean(r.brokerUserId),
      name: r.name,
      phone: r.phone,
      email: r.email ?? "",
      message: r.message ?? "",
      status: r.status,
      createdAt: r.createdAt ?? null,
    })),
  });
}
