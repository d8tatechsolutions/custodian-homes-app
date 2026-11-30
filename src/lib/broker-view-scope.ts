import { getAdminAssignmentScope } from "@/lib/permissions";
import { Property } from "@/models/Property";

/**
 * Which broker authorizations and commission agreements an account may list:
 * - a broker: their own;
 * - an owner: those on properties they own or manage;
 * - a system admin: all of them;
 * - anyone else: none (the route answers 403).
 */
export type BrokerViewScope =
  | { kind: "broker"; brokerId: string }
  | { kind: "properties"; propertyIds: string[] }
  | { kind: "all" }
  | { kind: "forbidden" };

export async function brokerViewScope(userId: string, role: string): Promise<BrokerViewScope> {
  if (role === "broker") return { kind: "broker", brokerId: userId };
  if (role === "system-admin") return { kind: "all" };
  if (role !== "admin") return { kind: "forbidden" };
  const [owned, scope] = await Promise.all([
    Property.find({ ownerId: userId }).select("_id").lean<{ _id: unknown }[]>(),
    getAdminAssignmentScope(userId, "property:read" as never),
  ]);
  return {
    kind: "properties",
    propertyIds: [...new Set([...owned.map((p) => String(p._id)), ...scope.propertyScopeIds])],
  };
}

/**
 * Builds the Mongo filter for a list, applying the optional URL filters only
 * inside the actor's scope. Returns null when the request can match nothing.
 */
export function scopedBrokerFilter(
  scope: Exclude<BrokerViewScope, { kind: "forbidden" }>,
  params: { brokerId?: string | null; propertyId?: string | null },
): Record<string, unknown> | null {
  const query: Record<string, unknown> = {};
  if (scope.kind === "broker") {
    query.brokerId = scope.brokerId;
  } else if (params.brokerId) {
    query.brokerId = params.brokerId;
  }
  if (scope.kind === "properties") {
    if (params.propertyId) {
      if (!scope.propertyIds.includes(params.propertyId)) return null;
      query.propertyId = params.propertyId;
    } else {
      query.propertyId = { $in: scope.propertyIds };
    }
  } else if (params.propertyId) {
    query.propertyId = params.propertyId;
  }
  return query;
}

/** Adds each row's property title (lists show names, not ids). Unknown → "A property". */
export async function withPropertyTitles<T extends { propertyId?: string }>(
  rows: T[],
): Promise<(T & { propertyTitle: string })[]> {
  const ids = [...new Set(rows.map((r) => r.propertyId).filter((id): id is string => !!id))];
  const properties = ids.length
    ? await Property.find({ _id: { $in: ids } })
        .select("title")
        .lean<{ _id: unknown; title?: string }[]>()
    : [];
  const titleById = new Map(properties.map((p) => [String(p._id), p.title?.trim() || ""]));
  return rows.map((r) => ({
    ...r,
    propertyTitle: (r.propertyId && titleById.get(r.propertyId)) || "A property",
  }));
}
