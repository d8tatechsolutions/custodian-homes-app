import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordInvoiceAudit } from "@/lib/audit-records";
import { authenticateSession } from "@/lib/auth-scope";
import {
  clearReview,
  confirmPendingPayment,
  declinePendingPayment,
  PaymentRecordError,
  reversePayment,
} from "@/lib/invoice-payments";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { Invoice } from "@/models/Invoice";
import { InvoicePayment } from "@/models/InvoicePayment";
import { User } from "@/models/User";

const actionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }),
  z.object({ action: z.literal("reviewed") }),
  z.object({
    action: z.enum(["decline", "reverse"]),
    reason: z.string().trim().min(3, "Give a reason").max(500),
  }),
]);

/**
 * confirm / decline: a caretaker's cash entry (owner, manager, custodian).
 * reverse: a counted payment recorded by mistake, with a reason (owner and
 * manager only, decision PAY-6). reviewed: an online amount looked at.
 */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const gate = await requirePermission(request, "invoice:mark-paid");
  if (gate) return gate;
  await connectToDatabase();
  const entry = (await InvoicePayment.findById(id).select("invoiceId amount").lean()) as {
    invoiceId: string;
    amount: number;
  } | null;
  if (!entry) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const invoice = await Invoice.findById(entry.invoiceId).lean();
  if (!invoice) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const scoped = await requirePermission(request, "invoice:mark-paid", { resource: invoice });
  if (scoped) return scoped;
  const parsed = actionInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Choose an action" },
      { status: 400 },
    );
  }
  const auth = await authenticateSession(request);
  const user = (await User.findById(auth?.userId).select("role").lean()) as {
    role?: string;
  } | null;
  const actor = { userId: auth?.userId ?? "", role: user?.role ?? "" };
  const body = parsed.data;
  try {
    if (body.action === "confirm") await confirmPendingPayment(id, actor);
    else if (body.action === "decline") await declinePendingPayment(id, actor, body.reason);
    else if (body.action === "reverse") await reversePayment(id, actor, body.reason);
    else await clearReview(id);
  } catch (error) {
    if (error instanceof PaymentRecordError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
  if (body.action !== "reviewed") {
    const after = await Invoice.findById(entry.invoiceId).lean();
    await recordInvoiceAudit(
      request,
      actor,
      body.action === "reverse"
        ? "invoice.payment_reversed"
        : body.action === "confirm"
          ? "invoice.payment_confirmed"
          : "invoice.payment_declined",
      invoice,
      invoice,
      after ?? invoice,
      { amount: entry.amount, ...("reason" in body ? { reason: body.reason } : {}) },
    );
  }
  return NextResponse.json({ data: { id, action: body.action } });
}
