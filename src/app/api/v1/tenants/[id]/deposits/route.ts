import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { billingCurrency } from "@/lib/billing-currency";
import {
  DepositError,
  depositsFor,
  proposeDeductions,
  recordDepositPaid,
  settleDeposit,
} from "@/lib/deposits";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { DEDUCTION_KINDS, Deposit } from "@/models/Deposit";
import { Tenant } from "@/models/Tenant";
import { User } from "@/models/User";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function loadTenant(request: NextRequest, id: string) {
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const gate = await requirePermission(request, "tenant:manage");
  if (gate) return gate;
  await connectToDatabase();
  const tenant = (await Tenant.findOne({ _id: id, deletedAt: null })
    .select("_id ownerId propertyId")
    .lean()) as { _id: unknown; ownerId: string; propertyId: string } | null;
  if (!tenant) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const scoped = await requirePermission(request, "tenant:manage", {
    resource: { ownerId: tenant.ownerId, propertyId: tenant.propertyId },
  });
  if (scoped) return scoped;
  return tenant;
}

/** A tenant's deposits (decisions DEP-1..DEP-3). */
export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const tenant = await loadTenant(request, id);
  if (tenant instanceof NextResponse) return tenant;
  // `currency`: what a deposit recorded now is in (the property's).
  return NextResponse.json({
    data: await depositsFor([id]),
    currency: await billingCurrency({ propertyId: tenant.propertyId }),
  });
}

const objectId = z.string().refine(isValidObjectId, "Invalid id");
const actionInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("record"),
    amount: z.coerce.number().positive("Enter the amount").max(100_000_000),
    paidOn: z.coerce.date(),
  }),
  z.object({
    action: z.literal("propose"),
    depositId: objectId,
    deductions: z
      .array(
        z.object({
          kind: z.enum(DEDUCTION_KINDS),
          amount: z.coerce.number().positive().max(100_000_000),
          description: z.string().trim().min(2, "Say what each deduction is for").max(500),
          photos: z.array(z.string().trim().max(500)).max(10).optional(),
        }),
      )
      .max(20),
  }),
  z.object({
    action: z.literal("settle"),
    depositId: objectId,
    refundMethod: z.enum(["M-Pesa", "Bank", "Cash", "Cheque", "Other"]),
    refundReference: z.string().trim().max(100).optional(),
  }),
]);

/**
 * record: a deposit paid outside the platform. propose: deductions at move-out
 * (the tenant has 7 days to dispute). settle: unpaid rent, then deductions,
 * then the rest refunded. Owner and property manager only (checked inside).
 */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  const tenant = await loadTenant(request, id);
  if (tenant instanceof NextResponse) return tenant;
  const parsed = actionInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  const auth = await authenticateSession(request);
  const user = (await User.findById(auth?.userId).select("role").lean()) as {
    role?: string;
  } | null;
  const actor = { userId: auth?.userId ?? "", role: user?.role ?? "" };
  const body = parsed.data;
  if (body.action !== "record") {
    // The deposit must belong to this tenant.
    const owns = await Deposit.exists({ _id: body.depositId, tenantId: id });
    if (!owns) return NextResponse.json({ error: "Deposit not found" }, { status: 404 });
  }
  let result: unknown = null;
  try {
    if (body.action === "record") {
      result = await recordDepositPaid({ tenant, actor, amount: body.amount, paidOn: body.paidOn });
    } else if (body.action === "propose") {
      await proposeDeductions({ id: body.depositId, actor, deductions: body.deductions });
    } else {
      result = await settleDeposit({
        id: body.depositId,
        actor,
        refundMethod: body.refundMethod,
        refundReference: body.refundReference,
      });
    }
  } catch (error) {
    if (error instanceof DepositError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
  await writeAuditEvent({
    actor,
    action: `deposit.${body.action}`,
    entityType: "tenant",
    entityId: id,
    scope: { propertyId: tenant.propertyId },
    after: body.action === "propose" ? { deductions: body.deductions.length } : (result ?? {}),
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: result ?? { ok: true } });
}
