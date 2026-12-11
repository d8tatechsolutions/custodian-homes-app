import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordAudit } from "@/lib/audit-records";
import { roundFor } from "@/lib/currency";
import { guardWrite, saleActor } from "@/lib/sale-access";
import { notifySaleCommission } from "@/lib/sale-notify";
import { allowedCommissionMove } from "@/lib/sales";
import { SaleCommission, type SaleCommissionStatus } from "@/models/SaleCommission";

const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("mark_paid"),
    note: z.string().trim().max(500).optional().default(""),
  }),
  z.object({ action: z.literal("confirm") }),
  z.object({
    action: z.literal("dispute"),
    reason: z.string().trim().min(3, "Say what is wrong").max(1000),
  }),
  z.object({
    action: z.literal("resolve"),
    outcome: z.enum(["owed", "cancelled"]),
    /** In the sale's currency; the corrected amount when the outcome is "owed". */
    amount: z.coerce.number().finite().min(0).max(100_000_000_000).optional(),
    note: z.string().trim().min(3, "Explain the decision").max(1000),
  }),
]);

interface CommissionDoc {
  _id: unknown;
  ownerId: string;
  brokerUserId: string;
  propertyId: string;
  unitId?: string;
  title?: string;
  amount: number;
  currency?: string;
  status: SaleCommissionStatus;
}

/**
 * Moves a sale commission along (nothing is paid through the platform):
 * owner mark_paid; broker confirm or dispute; system admin resolve a dispute.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite(request, 20);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Commission not found" }, { status: 404 });
  }
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid action" },
      { status: 400 },
    );
  }
  const doc = (await SaleCommission.findById(id).lean()) as CommissionDoc | null;
  const side =
    actor.role === "system-admin"
      ? "system-admin"
      : doc && actor.role === "admin" && doc.ownerId === actor.userId
        ? "owner"
        : doc && actor.role === "broker" && doc.brokerUserId === actor.userId
          ? "broker"
          : null;
  // A suspended broker can still confirm or dispute money owed to them.
  if (!doc || !side) return NextResponse.json({ error: "Commission not found" }, { status: 404 });
  const body = parsed.data;
  if (!allowedCommissionMove(doc.status, body.action, side)) {
    return NextResponse.json({ error: "This step isn't possible now" }, { status: 409 });
  }

  const now = new Date();
  let set: Record<string, unknown>;
  let event: "paid" | "confirmed" | "disputed" | "resolved";
  let amount = doc.amount;
  if (body.action === "mark_paid") {
    set = { status: "paid", paidMarkedAt: now, paidNote: body.note };
    event = "paid";
  } else if (body.action === "confirm") {
    set = { status: "confirmed", confirmedAt: now };
    event = "confirmed";
  } else if (body.action === "dispute") {
    set = { status: "disputed", disputedAt: now, disputeReason: body.reason };
    event = "disputed";
  } else {
    if (body.outcome === "owed" && body.amount === undefined) {
      return NextResponse.json({ error: "Enter the amount owed" }, { status: 400 });
    }
    amount =
      body.outcome === "owed" ? roundFor(doc.currency, body.amount ?? doc.amount) : doc.amount;
    set = {
      status: body.outcome,
      amount,
      resolvedByUserId: actor.userId,
      resolvedAt: now,
      resolutionNote: body.note,
      // A fresh start: the owner pays (or pays the rest) and marks it again.
      paidMarkedAt: null,
      confirmedAt: null,
    };
    event = "resolved";
  }
  const res = await SaleCommission.updateOne({ _id: id, status: doc.status }, { $set: set });
  if (res.modifiedCount === 0) {
    return NextResponse.json({ error: "This step isn't possible now" }, { status: 409 });
  }
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: `sale_commission.${body.action}`,
    entityType: "sale_commission",
    entityId: id,
    scope: { propertyId: doc.propertyId, unitId: doc.unitId ?? "" },
    before: { status: doc.status, amount: doc.amount },
    after: { status: set.status, amount },
  });
  await notifySaleCommission({
    event,
    commissionId: id,
    ownerId: doc.ownerId,
    brokerUserId: doc.brokerUserId,
    title: doc.title ?? "",
    amount,
    currency: doc.currency,
  });
  return NextResponse.json({ data: { _id: id, status: set.status, amount } });
}
