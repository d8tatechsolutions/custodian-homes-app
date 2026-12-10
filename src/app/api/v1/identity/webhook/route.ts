import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { applyDecision, verifyWebhook } from "@/lib/identity";

/** Didit sends small JSON bodies; anything larger is refused before it is read in full. */
const MAX_BODY = 256_000;

/**
 * Didit's results. Exempt from the same-origin check (it is server to server),
 * so the signature is the only gate: every call is HMAC-checked and must be
 * recent. Duplicate deliveries change nothing.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.DIDIT_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  if (!verifyWebhook({ rawBody, headers: request.headers, secret })) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  try {
    const payload = JSON.parse(rawBody) as {
      session_id?: string;
      status?: string;
      decision?: unknown;
    };
    await applyDecision(payload);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[identity webhook]", error);
    // Didit retries on errors; a failure here is ours, so ask for a retry.
    return NextResponse.json({ error: "Try again" }, { status: 500 });
  }
}
