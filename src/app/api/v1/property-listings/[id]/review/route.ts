import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordAudit } from "@/lib/audit-records";
import { connectToDatabase } from "@/lib/mongoose";
import { decideListing, notifyPropertyDecision } from "@/lib/property-publish";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { requireSystemAdmin } from "@/lib/system-admin-guard";
import { Property } from "@/models/Property";

const input = z.object({
  decision: z.enum(["approve", "reject", "take_down"]),
  note: z.string().trim().max(1000).optional().default(""),
});

/**
 * System admin decides on a property the automatic check sent to a person
 * (approve → on Find a Home; reject with a reason the owner sees), or takes a
 * published property off Find a Home. After a rejection or take-down the
 * owner's next publish comes back to a person.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 60 });
  if (limited instanceof NextResponse) return limited;
  const originError = checkSameOrigin(request);
  if (originError) return originError;
  const actor = await requireSystemAdmin(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid property id" }, { status: 400 });
  }
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
  const { decision, note } = parsed.data;
  if (decision !== "approve" && !note) {
    return NextResponse.json({ error: "Tell the owner why" }, { status: 400 });
  }
  await connectToDatabase();
  const done = await decideListing(id, decision, note, actor.userId);
  if (!done) {
    return NextResponse.json(
      {
        error:
          decision === "take_down"
            ? "This property is not on Find a Home"
            : "This property is not waiting for review",
      },
      { status: 409 },
    );
  }
  const property = (await Property.findById(id).select("ownerId title").lean()) as {
    _id: unknown;
    ownerId?: string;
    title: string;
  } | null;
  await recordAudit({
    actor: { userId: actor.userId, role: "system-admin" },
    action:
      decision === "approve"
        ? "property.listing_approved"
        : decision === "take_down"
          ? "property.taken_down"
          : "property.listing_rejected",
    entityType: "Property",
    entityId: id,
    scope: { propertyId: id },
    after: { note },
  });
  if (property) await notifyPropertyDecision(property, decision, note);
  return NextResponse.json({ data: { id, decision } });
}
