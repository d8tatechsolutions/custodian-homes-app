import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSession } from "@/lib/auth-scope";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import {
  brokerCommission,
  listCommission,
  recordAdvance,
  requestPayout,
} from "@/lib/crm/commission";

const amount = z.coerce.number().positive("Enter the amount").max(100_000_000_000);
const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("payout"),
    userId: z.string().refine(isValidObjectId),
    amount,
    note: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal("advance"),
    userId: z.string().refine(isValidObjectId),
    party: z.enum(["staff", "broker"]),
    amount,
    note: z.string().trim().max(500).optional(),
  }),
]);

/**
 * Commission: the developer and finance see everyone; staff their own.
 * A broker sees theirs across every developer (`?all=1`).
 */
export async function GET(request: NextRequest) {
  if (new URL(request.url).searchParams.get("all") === "1") {
    const auth = await authenticateSession(request);
    if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (auth.role !== "broker") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ data: await brokerCommission(auth.userId) });
  }
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    return NextResponse.json({ data: await listCommission(actor) });
  } catch (error) {
    return crmErrorResponse(error, "Could not load commission");
  }
}

/** Finance asks to pay out (developer approves); the developer records advances. */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 20);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    if (parsed.data.action === "payout") {
      return NextResponse.json({ data: await requestPayout(write.actor, parsed.data) });
    }
    await recordAdvance(write.actor, parsed.data);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save");
  }
}
