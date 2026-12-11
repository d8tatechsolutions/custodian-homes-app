import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { billingCurrency } from "@/lib/billing-currency";
import { CURRENCY_CODES } from "@/lib/currency";
import { creditHistory, PaymentRecordError, recordRefund } from "@/lib/invoice-payments";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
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

/** A tenant's credit balance and its history (decision PAY-1/PAY-8). */
export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const tenant = await loadTenant(request, id);
  if (tenant instanceof NextResponse) return tenant;
  const currency = await billingCurrency({ propertyId: tenant.propertyId });
  return NextResponse.json({ data: await creditHistory(id, currency) });
}

const refundInput = z.object({
  amount: z.coerce.number().positive("Enter the amount").max(100_000_000),
  method: z.enum(["M-Pesa", "Bank", "Cash", "Cheque", "Other"]),
  reference: z.string().trim().max(100).optional(),
  reason: z.string().trim().min(3, "Give a reason").max(500),
  /** Credit kept in another currency (from before a switch); default: the current one. */
  currency: z.enum(CURRENCY_CODES).optional(),
});

/** Records money given back to the tenant out of their credit (owner or manager). */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  const tenant = await loadTenant(request, id);
  if (tenant instanceof NextResponse) return tenant;
  const parsed = refundInput.safeParse(await readJsonBody(request));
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
  try {
    const result = await recordRefund({
      tenantId: id,
      ownerId: tenant.ownerId,
      propertyId: tenant.propertyId,
      actor,
      ...parsed.data,
      currency: parsed.data.currency ?? (await billingCurrency({ propertyId: tenant.propertyId })),
    });
    await writeAuditEvent({
      actor,
      action: "tenant.refund_recorded",
      entityType: "tenant",
      entityId: id,
      scope: { propertyId: tenant.propertyId },
      after: {
        amount: parsed.data.amount,
        currency: parsed.data.currency,
        method: parsed.data.method,
        reason: parsed.data.reason,
      },
      request: {
        ip: request.headers.get("x-forwarded-for"),
        userAgent: request.headers.get("user-agent"),
      },
    }).catch(() => undefined);
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    if (error instanceof PaymentRecordError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
