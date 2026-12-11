import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { unitRentAt } from "@/lib/amounts";
import { connectToDatabase } from "@/lib/mongoose";
import { PUBLIC_PROPERTY_FIELDS } from "@/lib/public-property";
import { rateLimit } from "@/lib/rate-limit";
import { withUnitCounts } from "@/lib/unit-counts";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

/** Same cap as the device list (`DEVICE_SAVES_LIMIT`). */
const MAX_IDS = 50;
const ids = z
  .array(z.string().trim().refine(isValidObjectId, { message: "Invalid id" }))
  .max(MAX_IDS)
  .default([]);
const lookupInput = z.object({ propertyIds: ids, unitIds: ids }).strict();

// The same unit fields the public listing page shows.
const UNIT_PUBLIC_FIELDS =
  "propertyId name floorLevel floorLabel blockName rent beds baths area status floorId blockId layout";
// blocks and layoutRents only to work out each unit's rent; never sent.
const PROPERTY_CARD_FIELDS = "title location price currency images blocks layoutRents";

/**
 * Public details for the homes and units a signed-out visitor saved on their
 * device (the Saved page). Returns only what the public listing page shows to
 * anyone: homes that are published and vacant, and vacant units on those homes.
 * Ids that are not listed right now come back in `missing`. Nothing here
 * depends on who is signed in.
 */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;

  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    throw error;
  }
  const parsed = lookupInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid saved list" }, { status: 400 });
  }
  const propertyIds = [...new Set(parsed.data.propertyIds)];
  const unitIds = [...new Set(parsed.data.unitIds)];

  await connectToDatabase();

  const [properties, units] = await Promise.all([
    propertyIds.length > 0
      ? Property.find({
          _id: { $in: propertyIds },
          published: true,
          status: "available",
          deletedAt: null,
        })
          .select(PUBLIC_PROPERTY_FIELDS)
          .lean<{ _id: unknown }[]>()
      : [],
    unitIds.length > 0
      ? Unit.find({ _id: { $in: unitIds }, status: "available" })
          .select(UNIT_PUBLIC_FIELDS)
          .lean<{ _id: unknown; propertyId?: unknown }[]>()
      : [],
  ]);

  const unitPropertyIds = [...new Set(units.map((unit) => String(unit.propertyId ?? "")))].filter(
    (id) => isValidObjectId(id),
  );
  const unitProperties =
    unitPropertyIds.length > 0
      ? await Property.find({
          _id: { $in: unitPropertyIds },
          published: true,
          status: "available",
          deletedAt: null,
        })
          .select(PROPERTY_CARD_FIELDS)
          .lean<{ _id: unknown }[]>()
      : [];
  const unitPropertyById = new Map(unitProperties.map((p) => [String(p._id), p]));

  const propertyById = new Map(
    (await withUnitCounts(properties)).map((p) => [String(p._id), p] as const),
  );
  const unitById = new Map<string, Record<string, unknown>>();
  for (const unit of units) {
    const property = unitPropertyById.get(String(unit.propertyId ?? ""));
    if (!property) continue;
    const { blocks: _b, layoutRents: _r, ...card } = property as Record<string, unknown>;
    const { floorId: _f, blockId: _k, ...shown } = unit as Record<string, unknown>;
    unitById.set(String(unit._id), {
      ...shown,
      effectiveRent: unitRentAt(unit as never, property as never),
      property: card,
    });
  }

  // The device keeps the newest save last; show the newest first.
  const orderedProperties = propertyIds.flatMap((id) => propertyById.get(id) ?? []).reverse();
  const orderedUnits = unitIds.flatMap((id) => unitById.get(id) ?? []).reverse();

  return NextResponse.json({
    data: {
      properties: orderedProperties,
      units: orderedUnits,
      missing: {
        properties: propertyIds.filter((id) => !propertyById.has(id)),
        units: unitIds.filter((id) => !unitById.has(id)),
      },
    },
  });
}
