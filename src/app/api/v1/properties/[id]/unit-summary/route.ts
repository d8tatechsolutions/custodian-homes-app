import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { holdsUnits, type PropertyPurpose } from "@/lib/domain-enums";
import { floorName } from "@/lib/floor-names";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { effectivePurpose } from "@/lib/schemas/structure";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Compact unit availability summary for a public property view.
 *
 * Groups live (non-soft-deleted) units by block and floor so a property page
 * can show availability without rendering every unit.
 *
 * Public for published, available properties.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid property id" }, { status: 400 });
  }

  await connectToDatabase();

  const authUser = await authenticateSession(request);
  const isManager =
    authUser && ["caretaker", "custodian", "system-admin", "admin"].includes(authUser.role);
  const property = isManager
    ? await Property.findOne({ _id: id, deletedAt: null })
        .select("_id blocks ownerId purpose")
        .lean()
    : await Property.findOne({
        _id: id,
        status: "available",
        published: true,
        deletedAt: null,
      })
        .select("_id blocks purpose")
        .lean();
  if (!property) {
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  }
  if (isManager) {
    const permissionError = await requirePermission(request, "unit:read", { resource: property });
    if (permissionError) return permissionError;
  }

  const units = await Unit.find({
    propertyId: id,
    deletedAt: null,
  })
    .select("status floorLabel floorLevel blockName blockId floorId purpose")
    .lean();

  const statuses = ["available", "occupied", "maintenance"] as const;
  type Status = (typeof statuses)[number];
  type Counts = { total: number } & Record<Status, number>;
  const emptyCounts = (): Counts => ({
    total: 0,
    available: 0,
    occupied: 0,
    maintenance: 0,
  });
  type BlockDoc = {
    _id?: unknown;
    name: string;
    order?: number;
    purpose?: PropertyPurpose | null;
    kind?: string;
    floors?: { _id?: unknown; level: number; label?: string; purpose?: PropertyPurpose | null }[];
  };
  const propertyBlocks: BlockDoc[] = (property.blocks ?? []) as BlockDoc[];
  const propertyPurpose = (property as { purpose?: PropertyPurpose | null }).purpose ?? null;
  const blockById = new Map(propertyBlocks.map((b) => [String(b._id), b]));
  // Each unit's use: its own, else its floor's, else its block's, else the property's.
  const purposeOf = (unit: {
    purpose?: PropertyPurpose | null;
    blockId?: unknown;
    floorId?: unknown;
  }) => {
    const block = blockById.get(String(unit.blockId ?? ""));
    const floor = block?.floors?.find((fl) => String(fl._id) === String(unit.floorId ?? ""));
    return effectivePurpose(unit.purpose, floor?.purpose, block?.purpose, propertyPurpose);
  };
  // Parking floors hold no units, so list them by name for the page.
  const parking = propertyBlocks.flatMap((block) =>
    (block.floors ?? [])
      .filter((fl) => !holdsUnits(fl.purpose ?? block.purpose ?? null))
      .sort((a, b) => b.level - a.level)
      .map((fl) => ({
        block: block.name?.trim() || null,
        level: fl.level,
        label: floorName(fl.level, fl.label),
      })),
  );
  const blockOrder = new Map<string, number>(
    propertyBlocks.map((block, index) => [block.name, block.order ?? index]),
  );
  const floorGroups = new Map<
    string,
    Counts & { label: string; level: number; block: string | null; use: PropertyPurpose }
  >();
  const blockGroups = new Map<string, Counts>();

  for (const unit of units) {
    const level = typeof unit.floorLevel === "number" ? unit.floorLevel : 0;
    // A group of houses has no floors to name.
    const houses =
      blockById.get(String((unit as { blockId?: unknown }).blockId ?? ""))?.kind === "houses";
    const label = houses ? "Houses" : floorName(level, unit.floorLabel);
    const block = unit.blockName?.trim() || null;
    const key = `${block ?? ""}:${level}:${label}`;
    const floor = floorGroups.get(key) ?? {
      ...emptyCounts(),
      label,
      level,
      block,
      use: purposeOf(unit as never),
    };
    floor.total += 1;
    if (statuses.includes(unit.status as Status)) floor[unit.status as Status] += 1;
    floorGroups.set(key, floor);

    if (block) {
      const blockSummary = blockGroups.get(block) ?? emptyCounts();
      blockSummary.total += 1;
      if (statuses.includes(unit.status as Status)) blockSummary[unit.status as Status] += 1;
      blockGroups.set(block, blockSummary);
    }
  }

  const floors = Array.from(floorGroups.values()).sort(
    (a, b) =>
      (a.block ? (blockOrder.get(a.block) ?? Number.MAX_SAFE_INTEGER) : -1) -
        (b.block ? (blockOrder.get(b.block) ?? Number.MAX_SAFE_INTEGER) : -1) ||
      // Top floor first, basements last, as the building is seen.
      b.level - a.level ||
      a.label.localeCompare(b.label),
  );
  const blocks = Array.from(blockGroups, ([name, counts]) => ({ name, ...counts })).sort(
    (a, b) =>
      (blockOrder.get(a.name) ?? Number.MAX_SAFE_INTEGER) -
        (blockOrder.get(b.name) ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name),
  );

  return NextResponse.json({
    data: {
      propertyId: id,
      totalUnits: units.length,
      byStatus: units.reduce(
        (counts, unit) => {
          if (statuses.includes(unit.status as Status)) counts[unit.status as Status] += 1;
          return counts;
        },
        { available: 0, occupied: 0, maintenance: 0 },
      ),
      floors,
      blocks,
      parking,
    },
  });
}
