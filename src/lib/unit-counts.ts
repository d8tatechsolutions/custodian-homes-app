import { Unit } from "@/models/Unit";

/** How many units a property has, and how many of them are vacant (status "available"). */
export interface PublicUnitCounts {
  unitsTotal: number;
  unitsVacant: number;
}

/**
 * Vacant and total unit counts per property, for property cards (decision
 * 2026-11-30: people see the exact number of vacant units, not only a
 * property-level "Vacant"). Only these two numbers: safe for public listings.
 */
export async function unitCountsByProperty(
  propertyIds: string[],
): Promise<Map<string, PublicUnitCounts>> {
  const ids = [...new Set(propertyIds.filter(Boolean))];
  const counts = new Map<string, PublicUnitCounts>();
  if (ids.length === 0) return counts;
  // find (not aggregate) so the soft-delete filter and id casting apply.
  const rows = await Unit.find({ propertyId: { $in: ids } })
    .select("propertyId status")
    .lean<{ propertyId?: unknown; status?: string }[]>();
  for (const row of rows) {
    const key = String(row.propertyId ?? "");
    const entry = counts.get(key) ?? { unitsTotal: 0, unitsVacant: 0 };
    entry.unitsTotal += 1;
    if (row.status === "available") entry.unitsVacant += 1;
    counts.set(key, entry);
  }
  return counts;
}

/** Adds `unitsTotal` / `unitsVacant` to each property row. */
export async function withUnitCounts<T extends { _id?: unknown }>(
  rows: T[],
): Promise<(T & PublicUnitCounts)[]> {
  const counts = await unitCountsByProperty(rows.map((r) => String(r._id ?? "")));
  return rows.map((r) => ({
    ...r,
    ...(counts.get(String(r._id ?? "")) ?? { unitsTotal: 0, unitsVacant: 0 }),
  }));
}
