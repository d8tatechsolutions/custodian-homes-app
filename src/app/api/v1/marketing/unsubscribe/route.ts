import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { verifyUnsubscribe } from "@/lib/marketing-digest";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { User } from "@/models/User";

/**
 * One-click unsubscribe from marketing email. The link carries the person's id
 * and a signature only this server can make, so nobody can unsubscribe someone
 * else. GET (the link in the email) shows the confirmation page; POST is the
 * mail provider's one-click call (List-Unsubscribe-Post).
 */
async function unsubscribe(request: NextRequest): Promise<boolean> {
  const userId = request.nextUrl.searchParams.get("u") ?? "";
  const token = request.nextUrl.searchParams.get("t") ?? "";
  if (!isValidObjectId(userId) || token.length > 100 || !verifyUnsubscribe(userId, token)) {
    return false;
  }
  await connectToDatabase();
  await User.updateOne({ _id: userId }, { $set: { "settings.marketingEmails": false } });
  return true;
}

export async function GET(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const ok = await unsubscribe(request);
  return NextResponse.redirect(new URL(`/unsubscribed${ok ? "" : "?error=1"}`, request.url), 303);
}

export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const ok = await unsubscribe(request);
  return NextResponse.json(ok ? { ok: true } : { error: "Invalid link" }, {
    status: ok ? 200 : 400,
  });
}
