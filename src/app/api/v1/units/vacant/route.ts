import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { cleanFeatures, ensuiteCount, isKitchenType, isUnitLayout } from "@/lib/building";
import { convertMoney, currencyOf } from "@/lib/currency";
import { PUBLIC_EDGE_CACHE } from "@/lib/edge-cache";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { cached } from "@/lib/memory-cache";
import { connectToDatabase } from "@/lib/mongoose";
import { parsePagination } from "@/lib/pagination";
import { ratesForFilter } from "@/lib/price-filter";
import { effectivePurpose, effectiveRent, layoutRentOf } from "@/lib/schemas/structure";
import { brokersForUnits } from "@/lib/unit-broker";
import { notReservedFilter } from "@/lib/visits";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

/** Free-text filters are capped (public endpoint). */
const MAX_TEXT = 100;
/** Units read per request before filtering by rent (a large portfolio still answers fast). */
const MAX_UNITS = 2000;

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type BlockDoc = {
  _id?: unknown;
  rentOverride?: number | null;
  purpose?: string | null;
  floors?: { _id?: unknown; rentOverride?: number | null; purpose?: string | null }[];
};

/**
 * GET /api/v1/units/vacant — the Units tab of Find a Home: every vacant unit in
 * a published, available building (decision 2026-12-01: Find a Home shows
 * Buildings and Units; the Marketplace is the agents' and brokers' page).
 *
 * Filters: `search` (building, area or unit name), `type` (property type),
 * `maxRent` (in `currency`, KES by default), `beds` (minimum), `layout` (type of
 * home), `kitchen` (open/closed) and `balcony=1` (client request 2026-12-12).
 * Same answer for everyone, so the edge may cache it.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const { page, limit } = parsePagination({
    page: params.get("page") ?? undefined,
    limit: params.get("limit") ?? "20",
  });
  const search = (params.get("search") ?? "").trim().slice(0, MAX_TEXT);
  const type = (params.get("type") ?? "").trim().slice(0, MAX_TEXT);
  const maxRentRaw = Number(params.get("maxRent"));
  const maxRent = Number.isFinite(maxRentRaw) && maxRentRaw > 0 ? maxRentRaw : null;
  const bedsRaw = Number(params.get("beds"));
  const minBeds = Number.isInteger(bedsRaw) && bedsRaw > 0 ? Math.min(bedsRaw, 20) : null;
  // Only known values reach the query (never an object from the URL).
  const layoutParam = params.get("layout");
  const layout = isUnitLayout(layoutParam) ? layoutParam : null;
  const kitchenParam = params.get("kitchen");
  const kitchen = isKitchenType(kitchenParam) ? kitchenParam : null;
  const balcony = params.get("balcony") === "1";

  await connectToDatabase();

  const propertyFilter: Record<string, unknown> = { status: "available", published: true };
  if (type && type !== "all") propertyFilter.type = type;
  // Which buildings are listed is read once for a few seconds' worth of
  // visitors; the full record only for the homes on the page being shown.
  const properties = await cached(
    `vacant-listed:${type || "all"}`,
    15_000,
    async () => await Property.find(propertyFilter).select("_id title location").lean(),
  );
  const empty = NextResponse.json(
    { units: [], total: 0, page, limit, totalPages: 0 },
    { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } },
  );
  if (properties.length === 0) return empty;

  const unitFilter: Record<string, unknown> = {
    propertyId: { $in: properties.map((p) => String(p._id)) },
    status: "available",
    deletedAt: null,
    // Units reserved after a visit are off the market until released.
    $and: [notReservedFilter()],
  };
  if (minBeds) unitFilter.beds = { $gte: minBeds };
  if (layout) unitFilter.layout = layout;
  if (kitchen) unitFilter.kitchen = kitchen;
  if (balcony) unitFilter.features = "balcony";
  if (search) {
    // Buildings whose name or area match, or units whose own name matches.
    const pattern = new RegExp(escapeRegex(search), "i");
    const matching = properties
      .filter((p) => pattern.test(String(p.title ?? "")) || pattern.test(String(p.location ?? "")))
      .map((p) => String(p._id));
    unitFilter.$or = [{ propertyId: { $in: matching } }, { name: { $regex: pattern } }];
  }

  // A rent limit is checked against the building's own rent and currency, so
  // those homes are read first and cut into pages after; otherwise the database
  // returns just the page.
  const start = (page - 1) * limit;
  const query = Unit.find(unitFilter)
    .select(
      "_id propertyId name blockId blockName floorId floorLevel floorLabel rent beds baths area purpose layout hasDsq houseStyle storeys spanFloors features photos kitchen ensuites",
    )
    .sort({ propertyId: 1, floorLevel: 1, name: 1, _id: 1 });
  const [units, counted] = await Promise.all([
    maxRent === null ? query.skip(start).limit(limit).lean() : query.limit(MAX_UNITS).lean(),
    maxRent === null ? Unit.countDocuments(unitFilter) : null,
  ]);
  const details = await Property.find({
    _id: { $in: [...new Set(units.map((u) => String(u.propertyId)))] },
    ...propertyFilter,
  })
    .select("_id title location type price currency images blocks purpose layoutRents")
    .lean();
  const byId = new Map(details.map((p) => [String(p._id), p]));

  const rates = maxRent === null ? null : await ratesForFilter();
  const rows = units
    .map((unit) => {
      const property = byId.get(String(unit.propertyId));
      if (!property) return null;
      const blocks = (property.blocks ?? []) as BlockDoc[];
      const block = blocks.find((b) => String(b._id) === String(unit.blockId ?? ""));
      const floor = block?.floors?.find((f) => String(f._id) === String(unit.floorId ?? ""));
      const rent = effectiveRent(
        unit.rent,
        floor?.rentOverride,
        block?.rentOverride,
        Number(property.price ?? 0),
        layoutRentOf(property as never, unit.layout),
      );
      return {
        id: String(unit._id),
        name: unit.name,
        blockName: unit.blockName ?? "",
        floorLevel: unit.floorLevel ?? 0,
        floorLabel: unit.floorLabel ?? "",
        rent,
        beds: unit.beds ?? 0,
        baths: unit.baths ?? 0,
        area: unit.area ?? 0,
        purpose: effectivePurpose(
          unit.purpose as never,
          floor?.purpose as never,
          block?.purpose as never,
          property.purpose as never,
        ),
        layout: isUnitLayout(unit.layout) ? unit.layout : null,
        hasDsq: Boolean(unit.hasDsq),
        houseStyle: unit.houseStyle ?? null,
        storeys: unit.storeys ?? null,
        spanFloors: unit.spanFloors ?? 1,
        features: cleanFeatures(unit.features),
        kitchen: isKitchenType(unit.kitchen) ? unit.kitchen : null,
        ensuites: ensuiteCount(unit.ensuites),
        // The home's own first photo, else the property's.
        photo: (Array.isArray(unit.photos) ? unit.photos[0] : null) ?? null,
        // The rent's currency: the property's (client decision 2026-12-11).
        currency: currencyOf((property as { currency?: string }).currency),
        property: {
          id: String(property._id),
          title: property.title ?? "",
          location: property.location ?? "",
          type: property.type ?? "",
          image: Array.isArray(property.images) ? (property.images[0] ?? null) : null,
        },
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .filter((row) => {
      if (maxRent === null) return true;
      // The limit in this home's currency; kept when no rate is known.
      const limit = convertMoney(maxRent, params.get("currency"), row.currency, rates);
      return limit === null || row.rent <= limit;
    });

  const total = counted ?? rows.length;
  if (total === 0) return empty;
  const pageRows = maxRent === null ? rows : rows.slice(start, start + limit);
  // Listed by the approved broker, when there is one (decisions 2026-12-02).
  if (isBrokerBidsEnabled()) {
    const unitById = new Map(units.map((u) => [String(u._id), u]));
    const brokers = await brokersForUnits(
      pageRows.map((row) => ({
        _id: row.id,
        propertyId: row.property.id,
        blockId: unitById.get(row.id)?.blockId,
      })),
    );
    for (const row of pageRows) {
      const broker = brokers.get(row.id);
      if (broker)
        (row as typeof row & { broker?: { name: string } }).broker = { name: broker.name };
    }
  }
  return NextResponse.json(
    {
      units: pageRows,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
    { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } },
  );
}
