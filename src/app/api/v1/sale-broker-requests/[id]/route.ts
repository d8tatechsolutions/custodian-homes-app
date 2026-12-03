import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { publicErrorMessage } from "@/lib/public-error";
import { guardWrite, requireOwner, requireVerifiedBroker, saleActor } from "@/lib/sale-access";
import { brokerRespond, ownerRespond, SaleRequestError } from "@/lib/sale-requests";
import { saleRate } from "@/lib/sales";

const ownerInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept") }),
  z.object({ action: z.literal("reject"), note: z.string().trim().max(1000).optional() }),
  z.object({
    action: z.literal("counter"),
    rateBps: saleRate,
    note: z.string().trim().max(1000).optional(),
  }),
]);
const brokerInput = z.object({ action: z.enum(["accept", "decline", "withdraw"]) });

/** Owner: accept / reject / counter. Broker: accept or decline a counter, or withdraw. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite(request, 20);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await context.params;
  const body = await readJsonBody(request);
  try {
    if (actor.role === "broker") {
      const denied = await requireVerifiedBroker(actor);
      if (denied) return denied;
      const parsed = brokerInput.safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid answer" }, { status: 400 });
      const doc = await brokerRespond(id, actor.userId, parsed.data.action);
      return NextResponse.json({ data: { _id: String(doc._id), status: doc.status } });
    }
    const denied = requireOwner(actor);
    if (denied) return denied;
    const parsed = ownerInput.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid answer" },
        { status: 400 },
      );
    }
    const doc = await ownerRespond(id, actor.userId, parsed.data);
    return NextResponse.json({ data: { _id: String(doc._id), status: doc.status } });
  } catch (error) {
    if (error instanceof SaleRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: publicErrorMessage(error, "Could not update the request") },
      { status: 500 },
    );
  }
}
