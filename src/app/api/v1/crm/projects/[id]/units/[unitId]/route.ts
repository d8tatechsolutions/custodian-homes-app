import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { requestApproval } from "@/lib/crm/approvals";
import {
  allocateUnit,
  placeHold,
  releaseAllocation,
  releaseHold,
  setOffSale,
} from "@/lib/crm/stock";
import { ALLOCATION_BUCKETS } from "@/lib/crm/stock-rules";

const objectId = z.string().refine(isValidObjectId, "Invalid id");

const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("hold"), clientId: objectId }),
  z.object({ action: z.literal("release") }),
  z.object({
    action: z.literal("off_sale"),
    state: z.enum(["blocked", "withheld", "available"]),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("allocate"),
    bucket: z.enum(ALLOCATION_BUCKETS),
    party: z.string().trim().min(2, "Name the party").max(150),
  }),
  z.object({ action: z.literal("release_allocation") }),
  z.object({
    action: z.literal("request_release"),
    reason: z.string().trim().min(3, "Say why").max(500),
  }),
  z.object({
    action: z.literal("request_discount"),
    discountPercent: z.coerce.number().gt(0, "Enter the discount").lt(100),
    clientId: objectId.optional(),
    reason: z.string().trim().min(3, "Say why").max(500),
  }),
]);

/** A unit's state: hold, release, off sale, allocation, and requests for discounts or release. */
export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string; unitId: string }> },
) {
  const { id, unitId } = await ctx.params;
  const bad = validId(id) ?? validId(unitId);
  if (bad) return bad;
  const write = await crmWrite(request, 60);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  const { actor } = write;
  const body = parsed.data;
  try {
    const target = { developmentId: id, unitId };
    if (body.action === "hold") {
      const { until } = await placeHold(actor, { ...target, clientId: body.clientId });
      return NextResponse.json({ data: { until: until.toISOString() } });
    }
    if (body.action === "release") await releaseHold(actor, target);
    else if (body.action === "off_sale") await setOffSale(actor, { ...target, ...body });
    else if (body.action === "allocate") await allocateUnit(actor, { ...target, ...body });
    else if (body.action === "release_allocation") {
      if (actor.kind !== "developer") {
        return NextResponse.json({ error: "Only the developer can do this." }, { status: 403 });
      }
      await releaseAllocation(actor.developerId, { ...target, byUserId: actor.userId });
    } else if (body.action === "request_release") {
      if (actor.kind === "broker")
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      const { id: approvalId } = await requestApproval(actor, {
        kind: "bucket_release",
        developmentId: id,
        unitId,
        reason: body.reason,
      });
      return NextResponse.json({ data: { approvalId } });
    } else {
      if (actor.kind === "broker")
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      const { id: approvalId } = await requestApproval(actor, {
        kind: "discount",
        developmentId: id,
        unitId,
        clientId: body.clientId,
        payload: { discountPercent: body.discountPercent },
        reason: body.reason,
      });
      return NextResponse.json({ data: { approvalId } });
    }
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not update the unit");
  }
}
