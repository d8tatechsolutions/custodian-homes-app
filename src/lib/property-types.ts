/**
 * Property type keys. Historically these were a closed set, but the taxonomy is
 * now managed by the system administrator (see the `PropertyType` model and
 * `lib/property-type-store`). These three remain the built-in defaults that are
 * seeded into a fresh database.
 */
export const PROPERTY_TYPES = ["apartment", "villa", "bungalow"] as const;

export type BuiltinPropertyType = (typeof PROPERTY_TYPES)[number];

/**
 * A property type key. Built-in keys are known statically (for autocomplete),
 * but administrators can add more, so any non-empty string is accepted.
 */
export type PropertyType = BuiltinPropertyType | (string & {});

export const PROPERTY_TYPE_LABELS: Record<BuiltinPropertyType, string> = {
  apartment: "Apartment",
  villa: "Villa",
  bungalow: "Bungalow",
};

/**
 * Which tools a type opens when a property is added (client decision
 * 2026-12-12): the floors builder (homes, or shops and offices), the one-house
 * setup, or the houses generator for an estate. A preset only: every type can
 * still add blocks of floors or houses.
 */
export const PROPERTY_SETUPS = ["building", "house", "estate", "commercial"] as const;
export type PropertySetup = (typeof PROPERTY_SETUPS)[number];
export const PROPERTY_SETUP_LABELS: Record<PropertySetup, string> = {
  building: "Homes in a building",
  house: "Own-compound house",
  estate: "Estate or compound",
  commercial: "Commercial & mixed",
};

export function isPropertySetup(value: unknown): value is PropertySetup {
  return typeof value === "string" && (PROPERTY_SETUPS as readonly string[]).includes(value);
}

export interface PropertyTypeOption {
  id: string;
  key: string;
  label: string;
  order: number;
  active: boolean;
  setup: PropertySetup;
}

export interface SeedPropertyType {
  key: string;
  label: string;
  order: number;
  setup: PropertySetup;
}

/**
 * The built-in types, in the order the client approved (2026-12-12). Each is
 * added once when missing; a type the system admin renamed, switched off or
 * deleted stays that way. Apartment, Villa and Bungalow keep their keys.
 */
export const SEED_PROPERTY_TYPES: SeedPropertyType[] = [
  { key: "apartment", label: "Apartment", order: 0, setup: "building" },
  // Two types, not one (client 2026-12-12): a building of only single rooms or only bedsitters.
  { key: "single-rooms", label: "Single rooms", order: 3, setup: "building" },
  { key: "bedsitters", label: "Bedsitters", order: 14, setup: "building" },
  { key: "serviced-apartments", label: "Serviced apartments", order: 4, setup: "building" },
  { key: "hostel", label: "Hostel", order: 5, setup: "building" },
  { key: "bungalow", label: "Bungalow", order: 2, setup: "house" },
  { key: "maisonette", label: "Maisonette", order: 6, setup: "house" },
  { key: "villa", label: "Villa", order: 1, setup: "house" },
  { key: "townhouse", label: "Townhouse", order: 7, setup: "house" },
  { key: "mansion", label: "Mansion", order: 8, setup: "house" },
  { key: "estate", label: "Gated estate / community", order: 9, setup: "estate" },
  { key: "compound-houses", label: "Compound houses", order: 10, setup: "estate" },
  { key: "commercial", label: "Commercial building", order: 11, setup: "commercial" },
  { key: "office-block", label: "Office block", order: 12, setup: "commercial" },
  { key: "mixed-use", label: "Mixed-use building", order: 13, setup: "commercial" },
];

const BUILTIN_SETUPS = new Map(SEED_PROPERTY_TYPES.map((type) => [type.key, type.setup]));
const BUILTIN_RANK = new Map(SEED_PROPERTY_TYPES.map((type, index) => [type.key, index]));

/**
 * A type's setup: the one the system admin chose, else a built-in's own, else
 * the floors builder (types added before setups existed).
 */
export function propertyTypeSetup(key: string, stored?: unknown): PropertySetup {
  if (isPropertySetup(stored)) return stored;
  return BUILTIN_SETUPS.get(key) ?? "building";
}

/**
 * Types grouped by setup for the type list: groups in `PROPERTY_SETUPS` order,
 * built-ins in the approved order, then the admin's own by their order.
 */
export function groupPropertyTypes<T extends { key: string; setup: PropertySetup; order?: number }>(
  types: T[],
): { setup: PropertySetup; types: T[] }[] {
  const rank = (type: T) => BUILTIN_RANK.get(type.key) ?? 1000 + (type.order ?? 0);
  return PROPERTY_SETUPS.map((setup) => ({
    setup,
    types: types.filter((type) => type.setup === setup).sort((a, b) => rank(a) - rank(b)),
  })).filter((group) => group.types.length > 0);
}

/**
 * Turn a human label into a stable, URL-safe key, e.g. "Town House" ->
 * "town-house". Returns an empty string when the label has no usable
 * characters.
 */
export function slugifyPropertyTypeKey(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Resolve a display label for a key, preferring an explicitly supplied map
 * (e.g. fetched from the API) and falling back to the built-in labels/the raw
 * key for unknown values.
 */
export function propertyTypeLabel(
  key: string,
  labels?: Record<string, string> | ReadonlyMap<string, string>,
): string {
  if (labels) {
    if (typeof (labels as ReadonlyMap<string, string>).get === "function") {
      const found = (labels as ReadonlyMap<string, string>).get(key);
      if (found) return found;
    } else {
      const found = (labels as Record<string, string>)[key];
      if (found) return found;
    }
  }
  return (
    PROPERTY_TYPE_LABELS[key as BuiltinPropertyType] ??
    SEED_PROPERTY_TYPES.find((type) => type.key === key)?.label ??
    key
  );
}

export const PROPERTY_STATUSES = ["available", "occupied", "maintenance"] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const PROPERTY_STATUS_LABELS: Record<PropertyStatus, string> = {
  available: "Available",
  occupied: "Occupied",
  maintenance: "Maintenance",
};
