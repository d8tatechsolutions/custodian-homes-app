import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { auditActorFrom } from "@/lib/audit-actor";
import { auditRequest, recordAudit } from "@/lib/audit-records";
import { currentPeriod, PERIOD_REGEX } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { billingFor } from "@/lib/property-billing";
import { rateLimit } from "@/lib/rate-limit";
import {
  previousReadings,
  readingsFor,
  recordReading,
  WaterReadingError,
} from "@/lib/water-readings";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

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
  const property = (await Property.findById(id).select("_id ownerId billing").lean()) as {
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

/** INV-7: the month's sheet: every unit with its previous and this month's reading. */
export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const property = await loadProperty(request, id, "invoice:read");
  if (property instanceof NextResponse) return property;
  const asked = request.nextUrl.searchParams.get("period") ?? "";
  const period = PERIOD_REGEX.test(asked) ? asked : currentPeriod();
  const [units, readings, previous] = await Promise.all([
    Unit.find({ propertyId: id, deletedAt: null })
      .select("_id name")
      .sort({ name: 1 })
      .limit(2000)
      .lean() as Promise<Array<{ _id: unknown; name: string }>>,
    readingsFor(id, period),
    previousReadings(id, period),
  ]);
  const byUnit = new Map(readings.map((r) => [r.unitId, r]));
  return NextResponse.json({
    data: {
      period,
      rate: billingFor(property as never).waterRate,
      units: units.map((u) => ({
        unitId: String(u._id),
        name: u.name,
        previousReading: previous[String(u._id)] ?? null,
        reading: byUnit.get(String(u._id)) ?? null,
      })),
    },
  });
}

const input = z.object({
  unitId: z.string().refine(isValidObjectId, "Choose the unit"),
  period: z.string().regex(PERIOD_REGEX, "Choose the month"),
  currentReading: z.coerce.number().min(0, "Enter the meter reading").max(100_000_000),
  previousReading: z.coerce.number().min(0).max(100_000_000).optional(),
  photo: z.string().trim().max(500).optional(),
});

/** INV-7: record a unit's reading; it is charged on the tenant's invoice. */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 60 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  const property = await loadProperty(request, id, "invoice:manage");
  if (property instanceof NextResponse) return property;
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  // The unit must be on this property.
  const unit = await Unit.exists({ _id: parsed.data.unitId, propertyId: id, deletedAt: null });
  if (!unit) return NextResponse.json({ error: "Unit not found" }, { status: 404 });
  const actor = await auditActorFrom(request);
  try {
    const result = await recordReading({ ...parsed.data, actorUserId: actor.userId });
    await recordAudit({
      actor,
      action: "water.reading_recorded",
      entityType: "unit",
      entityId: parsed.data.unitId,
      scope: { propertyId: id, unitId: parsed.data.unitId },
      after: { period: parsed.data.period, ...result },
      request: auditRequest(request),
    });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    if (error instanceof WaterReadingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
