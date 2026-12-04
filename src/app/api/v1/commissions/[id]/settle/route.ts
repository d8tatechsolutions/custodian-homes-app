import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { auditActorFrom } from "@/lib/audit-actor";
import { auditRequest, recordAudit } from "@/lib/audit-records";
import {
  answerCommissionPayment,
  CommissionSettlementError,
  markCommissionPaid,
  restoreCommission,
} from "@/lib/commission-settlement";
import { rateLimit } from "@/lib/rate-limit";

const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("mark-paid"),
    method: z.enum(["M-Pesa", "Bank", "Cash", "Cheque", "Other"]),
    reference: z.string().trim().min(1, "Add the payment reference").max(120),
  }),
  z.object({ action: z.literal("confirm") }),
  z.object({ action: z.literal("dispute"), reason: z.string().trim().min(5).max(1000) }),
  z.object({ action: z.literal("restore") }),
]);

/**
 * Broker commission settled outside the platform (BRK-3): the owner side marks
 * it paid, the broker confirms or disputes; the system administrator may undo
 * an automatic claw-back (BRK-1). Who may do what is checked in the library.
 */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const actor = await auditActorFrom(request);
  if (!actor.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  const body = parsed.data;
  try {
    if (body.action === "mark-paid") {
      await markCommissionPaid({
        accrualId: id,
        actor,
        method: body.method,
        reference: body.reference,
      });
    } else if (body.action === "restore") {
      await restoreCommission({ accrualId: id, actor });
    } else {
      if (actor.role !== "broker")
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      await answerCommissionPayment({
        accrualId: id,
        brokerUserId: actor.userId,
        answer: body.action,
        reason: body.action === "dispute" ? body.reason : undefined,
      });
    }
  } catch (error) {
    if (error instanceof CommissionSettlementError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
  await recordAudit({
    actor,
    action: `commission.${body.action.replace("-", "_")}`,
    entityType: "commission_accrual",
    entityId: id,
    after: body.action === "mark-paid" ? { method: body.method, reference: body.reference } : {},
    request: auditRequest(request),
  });
  return NextResponse.json({ data: { ok: true } });
}
