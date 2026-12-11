import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { billingFor } from "@/lib/property-billing";
import { rateLimit } from "@/lib/rate-limit";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function loadProperty(
  request: NextRequest,
  id: string,
  action: "invoice:read" | "invoice:manage",
) {
  if (!isValidObjectId(id))
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  const gate = await requirePermission(request, action);
  if (gate) return gate;
  await connectToDatabase();
  const property = (await Property.findById(id).select("ownerId billing").lean()) as {
    _id: unknown;
    ownerId: string;
    billing?: unknown;
  } | null;
  if (!property) return NextResponse.json({ error: "Property not found" }, { status: 404 });
  const scoped = await requirePermission(request, action, {
    resource: { ownerId: property.ownerId, propertyId: id },
  });
  if (scoped) return scoped;
  return property;
}

/** The property's billing settings (decisions 2026-12-03), with defaults filled in. */
export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const property = await loadProperty(request, id, "invoice:read");
  if (property instanceof NextResponse) return property;
  return NextResponse.json({ data: billingFor(property as never) });
}

const billingInput = z.object({
  dueDay: z.coerce.number().int().min(1).max(28),
  prorate: z.boolean(),
  depositMonths: z.coerce.number().min(0).max(12),
  noticeDays: z.coerce.number().int().min(0).max(365),
  rentNoticeDays: z.coerce.number().int().min(0).max(365),
  lateFee: z.object({
    percent: z.coerce.number().min(0).max(100),
    cap: z.coerce.number().min(0).max(10_000_000),
    afterDays: z.coerce.number().int().min(0).max(90),
  }),
  waterRate: z.coerce.number().min(0).max(100_000),
});

/** Changed by the owner or the property manager only: these are money rules. */
export async function PUT(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  const property = await loadProperty(request, id, "invoice:manage");
  if (property instanceof NextResponse) return property;
  const auth = await authenticateSession(request);
  const user = (await User.findById(auth?.userId).select("role").lean()) as {
    role?: string;
  } | null;
  if (user?.role !== "admin" && user?.role !== "system-admin") {
    return NextResponse.json(
      { error: "Only the owner or the property manager can change billing settings" },
      { status: 403 },
    );
  }
  const parsed = billingInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the settings" },
      { status: 400 },
    );
  }
  const before = billingFor(property as never);
  // INV-4: a late fee applies only to invoices falling due after it was turned
  // on, never to ones already overdue.
  const lateFeeFrom =
    parsed.data.lateFee.percent > 0
      ? before.lateFee.percent > 0 && before.lateFeeFrom
        ? before.lateFeeFrom
        : new Date()
      : null;
  await Property.updateOne({ _id: id }, { $set: { billing: { ...parsed.data, lateFeeFrom } } });
  await writeAuditEvent({
    actor: { userId: auth?.userId ?? "", role: user?.role ?? "" },
    action: "property.billing_updated",
    entityType: "property",
    entityId: id,
    scope: { propertyId: id },
    before: before as unknown as Record<string, unknown>,
    after: parsed.data as unknown as Record<string, unknown>,
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: parsed.data });
}
