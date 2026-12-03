import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { guardWrite, saleActor } from "@/lib/sale-access";
import { SaleEnquiry } from "@/models/SaleEnquiry";

const input = z.object({ status: z.enum(["new", "contacted", "closed"]) });

/** The owner (or the broker who brought the buyer) tracks where an enquiry stands. */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite(request, 30);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await context.params;
  if (!isValidObjectId(id))
    return NextResponse.json({ error: "Enquiry not found" }, { status: 404 });
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  let owner: Record<string, unknown>;
  if (actor.role === "admin") owner = { ownerId: actor.userId };
  else if (actor.role === "broker") owner = { brokerUserId: actor.userId };
  else return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const res = await SaleEnquiry.updateOne(
    { _id: id, ...owner },
    { $set: { status: parsed.data.status } },
  );
  if (res.matchedCount === 0) {
    return NextResponse.json({ error: "Enquiry not found" }, { status: 404 });
  }
  return NextResponse.json({ data: { _id: id, status: parsed.data.status } });
}
