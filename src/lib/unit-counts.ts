import { DEFAULT_PROPERTY_PURPOSE, type PropertyPurpose } from "@/lib/domain-enums";
import { effectivePurpose } from "@/lib/schemas/structure";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

export interface UseCounts {
  total: number;
  vacant: number;
}

/**
 * How many units a property has and how many are vacant (status "available"),
 * in total and per use (homes, shops, offices…). Only counts: safe for public
 * listings (decisions 2026-11-30 and 2026-12-01).
 */
export interface PublicUnitCounts {
  unitsTotal: number;
  unitsVacant: number;
  /** Per use, only uses the property actually has. */
  unitsByUse: Partial<Record<PropertyPurpose, UseCounts>>;
}

interface UnitRow {
  propertyId?: unknown;
  status?: string;
  purpose?: PropertyPurpose | null;
  blockId?: unknown;
  floorId?: unknown;
}

interface PropertyUses {
  _id: unknown;
  purpose?: PropertyPurpose | null;
  blocks?: {
    _id: unknown;
    purpose?: PropertyPurpose | null;
    floors?: { _id: unknown; purpose?: PropertyPurpose | null }[];
  }[];
}

const empty = (): PublicUnitCounts => ({ unitsTotal: 0, unitsVacant: 0, unitsByUse: {} });

export async function unitCountsByProperty(
  propertyIds: string[],
): Promise<Map<string, PublicUnitCounts>> {
  const ids = [...new Set(propertyIds.filter(Boolean))];
  const counts = new Map<string, PublicUnitCounts>();
  if (ids.length === 0) return counts;
  // find (not aggregate) so the soft-delete filter and id casting apply.
  const [rows, properties] = await Promise.all([
    Unit.find({ propertyId: { $in: ids } })
      .select("propertyId status purpose blockId floorId")
      .lean<UnitRow[]>(),
    Property.find({ _id: { $in: ids } })
      .select("purpose blocks._id blocks.purpose blocks.floors._id blocks.floors.purpose")
      .lean<PropertyUses[]>(),
  ]);

  // A unit's use: its own, else its floor's, else its block's, else the property's.
  const purposeOf = new Map<string, (row: UnitRow) => PropertyPurpose>();
  for (const p of properties ?? []) {
    const blocks = new Map((p.blocks ?? []).map((b) => [String(b._id), b]));
    purposeOf.set(String(p._id), (row) => {
      const block = blocks.get(String(row.blockId ?? ""));
      const floor = block?.floors?.find((f) => String(f._id) === String(row.floorId ?? ""));
      return effectivePurpose(row.purpose, floor?.purpose, block?.purpose, p.purpose);
    });
  }

  for (const row of rows) {
    const key = String(row.propertyId ?? "");
    const entry = counts.get(key) ?? empty();
    const use = purposeOf.get(key)?.(row) ?? row.purpose ?? DEFAULT_PROPERTY_PURPOSE;
    const vacant = row.status === "available";
    entry.unitsTotal += 1;
    if (vacant) entry.unitsVacant += 1;
    const byUse = entry.unitsByUse[use] ?? { total: 0, vacant: 0 };
    byUse.total += 1;
    if (vacant) byUse.vacant += 1;
    entry.unitsByUse[use] = byUse;
    counts.set(key, entry);
  }
  return counts;
}

/** Adds `unitsTotal` / `unitsVacant` / `unitsByUse` to each property row. */
export async function withUnitCounts<T extends { _id?: unknown }>(
  rows: T[],
): Promise<(T & PublicUnitCounts)[]> {
  const counts = await unitCountsByProperty(rows.map((r) => String(r._id ?? "")));
  return rows.map((r) => ({ ...r, ...(counts.get(String(r._id ?? "")) ?? empty()) }));
}
