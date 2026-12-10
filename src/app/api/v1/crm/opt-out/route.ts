import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { optOut, verifyOptOut } from "@/lib/crm/messages";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Opt-out from a developer's emails and texts. The link is signed per contact.
 * GET (the link) shows the confirmation page; POST is the mail provider's
 * one-click call (List-Unsubscribe-Post).
 */
async function apply(request: NextRequest): Promise<boolean> {
  const p = request.nextUrl.searchParams;
  const input = {
    d: p.get("d") ?? "",
    c: p.get("c") ?? "",
    ch: p.get("ch") ?? "",
    t: p.get("t") ?? "",
  };
  if (
    input.c.length > 254 ||
    input.t.length > 100 ||
    !/^[a-f0-9]{24}$/.test(input.d) ||
    !verifyOptOut(input)
  ) {
    return false;
  }
  await optOut({
    developerId: input.d,
    contact: input.c,
    channel: input.ch as "email" | "sms",
    reason: "link",
  });
  return true;
}

export async function GET(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const ok = await apply(request);
  return NextResponse.redirect(
    new URL(`/unsubscribed?developer=1${ok ? "" : "&error=1"}`, request.url),
    303,
  );
}

export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const ok = await apply(request);
  return NextResponse.json(ok ? { ok: true } : { error: "Invalid link" }, {
    status: ok ? 200 : 400,
  });
}
