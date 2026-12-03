import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { isHomeSeeker } from "@/lib/roles";
import { Property } from "@/models/Property";
import { PropertyFavorite } from "@/models/PropertyFavorite";
import { Unit } from "@/models/Unit";
import { UnitFavorite } from "@/models/UnitFavorite";

const MAX_IDS = 50;

/** Upserts that lost a race with another tab hit the unique index: those were already saved. */
async function upsertCount(write: () => Promise<{ upsertedCount?: number }>): Promise<number> {
  try {
    return (await write()).upsertedCount ?? 0;
  } catch (error) {
    const writeErrors = (error as { writeErrors?: { code?: number }[] })?.writeErrors;
    const duplicateOnly =
      (error as { code?: number })?.code === 11000 ||
      (Array.isArray(writeErrors) &&
        writeErrors.length > 0 &&
        writeErrors.every((e) => e?.code === 11000));
    if (!duplicateOnly) throw error;
    const result = (error as { result?: { upsertedCount?: number } })?.result;
    return result?.upsertedCount ?? 0;
  }
}
const ids = z
  .array(z.string().trim().refine(isValidObjectId, { message: "Invalid id" }))
  .max(MAX_IDS)
  .default([]);
const mergeInput = z.object({ propertyIds: ids, unitIds: ids }).strict();

/**
 * Adds the homes and units a visitor saved on this device to their account
 * when they sign in (decision 2026-11-30). Tenants only. It only ever adds:
 * nothing already in the account is removed, ids already saved are left as
 * they are, and the rules for saving one at a time apply (homes must be
 * published and vacant; units must be on a published home). Returns how many
 * were new.
 */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHomeSeeker(auth.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    throw error;
  }
  const parsed = mergeInput.safeParse(body);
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
          .select("_id")
          .lean<{ _id: unknown }[]>()
      : [],
    unitIds.length > 0
      ? Unit.find({ _id: { $in: unitIds } })
          .select("_id propertyId")
          .lean<{ _id: unknown; propertyId?: unknown }[]>()
      : [],
  ]);
  const unitPropertyIds = [...new Set(units.map((u) => String(u.propertyId ?? "")))].filter((id) =>
    isValidObjectId(id),
  );
  const unitProperties =
    unitPropertyIds.length > 0
      ? await Property.find({ _id: { $in: unitPropertyIds }, published: true, deletedAt: null })
          .select("_id")
          .lean<{ _id: unknown }[]>()
      : [];
  const publishedUnitProperties = new Set(unitProperties.map((p) => String(p._id)));
  const eligibleUnits = units.filter((u) => publishedUnitProperties.has(String(u.propertyId)));

  // Upserts with $setOnInsert: a home or unit already saved is left exactly as it is.
  const [addedProperties, addedUnits] = await Promise.all([
    properties.length > 0
      ? upsertCount(() =>
          PropertyFavorite.bulkWrite(
            properties.map((p) => ({
              updateOne: {
                filter: { userId: auth.userId, propertyId: String(p._id) },
                update: { $setOnInsert: { userId: auth.userId, propertyId: String(p._id) } },
                upsert: true,
              },
            })),
            { ordered: false },
          ),
        )
      : 0,
    eligibleUnits.length > 0
      ? upsertCount(() =>
          UnitFavorite.bulkWrite(
            eligibleUnits.map((u) => ({
              updateOne: {
                filter: { userId: auth.userId, unitId: String(u._id) },
                update: {
                  $setOnInsert: {
                    userId: auth.userId,
                    unitId: String(u._id),
                    propertyId: String(u.propertyId),
                  },
                },
                upsert: true,
              },
            })),
            { ordered: false },
          ),
        )
      : 0,
  ]);

  return NextResponse.json({
    data: {
      addedProperties,
      addedUnits,
    },
  });
}
