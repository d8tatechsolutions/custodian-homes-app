import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { managementActor } from "@/lib/manager-api";
import { notifyUser } from "@/lib/notifications";
import { rateLimit } from "@/lib/rate-limit";
import { Remittance } from "@/models/Remittance";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const answerInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }),
  z.object({
    action: z.literal("dispute"),
    reason: z.string().trim().min(3, "Say what is wrong").max(500),
  }),
]);

/** The owner confirms a remittance, or disputes it with a reason. */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const actor = await managementActor(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const parsed = answerInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Choose confirm or dispute" },
      { status: 400 },
    );
  }
  const now = new Date();
  const set =
    parsed.data.action === "confirm"
      ? { status: "confirmed", confirmedAt: now }
      : { status: "disputed", disputedAt: now, disputeReason: parsed.data.reason };
  const updated = (await Remittance.findOneAndUpdate(
    { _id: id, ownerId: actor.userId, status: "recorded" },
    { $set: set },
    { returnDocument: "after" },
  ).lean()) as { managerUserId: string; propertyId: string; period: string } | null;
  if (!updated) {
    return NextResponse.json({ error: "This record can't be changed now" }, { status: 409 });
  }

  const confirmed = parsed.data.action === "confirm";
  await notifyUser(updated.managerUserId, {
    type: "manager:remittance",
    title: confirmed ? "Remittance confirmed" : "Remittance disputed",
    body: confirmed
      ? `The owner confirmed the money you sent for ${updated.period}.`
      : `The owner disputed the money you recorded for ${updated.period}.`,
    localize: (t) => ({
      title: t(confirmed ? "Remittance confirmed" : "Remittance disputed"),
      body: t(
        confirmed
          ? "The owner confirmed the money you sent for {month}."
          : "The owner disputed the money you recorded for {month}.",
        { month: updated.period },
      ),
    }),
    data: { eventId: `${id}:${confirmed ? "confirmed" : "disputed"}`, remittanceId: id },
    link: "/dashboard/admin/management",
    channels: ["in-app", "email"],
  });
  await writeAuditEvent({
    actor: { userId: actor.userId, role: actor.role },
    action: confirmed ? "remittance.confirmed" : "remittance.disputed",
    entityType: "remittance",
    entityId: id,
    scope: { propertyId: updated.propertyId },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: { id, status: set.status } });
}
