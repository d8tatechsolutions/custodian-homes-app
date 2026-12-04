import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { developmentErrorResponse, firstIssue, ownerAccountActor } from "@/lib/development-api";
import {
  closeReservation,
  confirmReservation,
  markSold,
  recordInstalmentPayment,
} from "@/lib/developments";
import { rateLimit } from "@/lib/rate-limit";

const objectId = z.string().refine(isValidObjectId, "Invalid id");

const actionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm"), brokerUserId: objectId.optional() }),
  z.object({
    action: z.enum(["decline", "cancel"]),
    reason: z.string().trim().min(3, "Say why").max(500),
  }),
  z.object({
    action: z.literal("pay"),
    number: z.coerce.number().int().min(0).max(120),
    amount: z.coerce.number().positive("Enter the amount").max(100_000_000_000),
    paidOn: z.coerce.date(),
    method: z.enum(["mpesa", "bank", "cash", "other"]),
    reference: z.string().trim().max(100).optional(),
  }),
  z.object({ action: z.literal("sold") }),
]);

/**
 * The developer's side of a reservation: confirm (deposit agreed, unit
 * reserved, plan made), decline or cancel with a reason, record a payment
 * against an instalment, or mark it sold.
 */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = actionInput.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  const body = parsed.data;
  let result: Record<string, unknown> = {};
  try {
    if (body.action === "confirm") {
      await confirmReservation({ id, developerId: auth.userId, brokerUserId: body.brokerUserId });
    } else if (body.action === "decline" || body.action === "cancel") {
      await closeReservation({ id, developerId: auth.userId, reason: body.reason });
    } else if (body.action === "pay") {
      result = await recordInstalmentPayment({ id, developerId: auth.userId, ...body });
    } else {
      await markSold({ id, developerId: auth.userId });
    }
  } catch (error) {
    return developmentErrorResponse(error, "Could not update the reservation");
  }
  await writeAuditEvent({
    actor: { userId: auth.userId, role: auth.role },
    action: `reservation.${body.action}`,
    entityType: "reservation",
    entityId: id,
    ...(body.action === "pay"
      ? { after: { number: body.number, amount: body.amount, method: body.method } }
      : {}),
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: { id, action: body.action, ...result } });
}
