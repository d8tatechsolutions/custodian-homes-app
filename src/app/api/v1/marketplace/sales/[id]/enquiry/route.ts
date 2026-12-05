import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { durableRateLimit } from "@/lib/durable-rate-limit";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { connectToDatabase } from "@/lib/mongoose";
import { isValidMobile } from "@/lib/phone";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { notifySaleEnquiry } from "@/lib/sale-notify";
import { isSaleLive, type SaleListingDoc } from "@/lib/sales";
import { SaleEnquiry } from "@/models/SaleEnquiry";
import { SaleListing } from "@/models/SaleListing";

const input = z.object({
  name: z.string().trim().min(2, "Enter your name").max(120),
  phone: z.string().trim().max(32).refine(isValidMobile, "Enter your phone with its country code"),
  email: z
    .union([z.string().trim().email().max(200), z.literal("")])
    .optional()
    .default(""),
  message: z.string().trim().max(2000).optional().default(""),
  /** The broker's share code from the link the buyer opened, if any. */
  ref: z.string().trim().max(40).optional().default(""),
  /** Honeypot: hidden in the form; bots fill it, people don't. */
  website: z.string().max(200).optional().default(""),
});

/**
 * A buyer's enquiry on an owner's home for sale. It reaches the owner (and
 * credits the broker when it came through their share link). Public, so it
 * is tightly rate-limited and bot-filtered.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isBrokerBidsEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const limit = await rateLimit(request, { windowMs: 10 * 60_000, limit: 5 });
  if (limit instanceof NextResponse) return limit;
  const originError = checkSameOrigin(request);
  if (originError) return originError;
  const durable = await durableRateLimit(request, {
    key: "sale-enquiry",
    windowMs: 60 * 60_000,
    limit: 10,
  });
  if (durable) return durable;

  const { id } = await context.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check your details" },
      { status: 400 },
    );
  }
  // Pretend success to bots so they don't retry with a different payload.
  if (parsed.data.website) return NextResponse.json({ data: { ok: true } }, { status: 201 });

  await connectToDatabase();
  const listing = (await SaleListing.findById(id)
    .select("status expiresAt ownerId title broker")
    .lean()) as Pick<
    SaleListingDoc,
    "status" | "expiresAt" | "ownerId" | "title" | "broker"
  > | null;
  if (!listing || !isSaleLive(listing)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const code = listing.broker?.shareCode ?? "";
  const brokerUserId = code && parsed.data.ref === code ? (listing.broker?.userId ?? "") : "";

  const enquiry = await SaleEnquiry.create({
    saleListingId: id,
    ownerId: listing.ownerId,
    brokerUserId,
    name: parsed.data.name,
    phone: parsed.data.phone,
    email: parsed.data.email,
    message: parsed.data.message,
  });
  await notifySaleEnquiry({
    enquiryId: String(enquiry._id),
    ownerId: listing.ownerId,
    brokerUserId,
    title: listing.title,
  });
  return NextResponse.json({ data: { ok: true } }, { status: 201 });
}
