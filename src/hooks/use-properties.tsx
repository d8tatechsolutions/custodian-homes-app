"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  BlockKind,
  DsqMode,
  FloorSpecial,
  HouseStyle,
  KitchenType,
  NumberingStyle,
  UnitFeature,
  UnitLayout,
} from "@/lib/building";
import type { PropertyPurpose } from "@/lib/domain-enums";
import type { UpperFloorMode } from "@/lib/duplex-layout";
import type { HomeCountryCode } from "@/lib/home-countries";
import type { CheckReason } from "@/lib/listing-check/rules";
import type { PropertyStatus, PropertyType } from "@/lib/property-types";
import { isUserFacingError } from "@/lib/public-error";

export type { PropertyPurpose, PropertyStatus };

export interface PropertyFloor {
  _id: string;
  level: number;
  label: string;
  unitsPerFloor: number;
  rentOverride: number | null;
  purpose?: PropertyPurpose | null;
  duplex?: boolean | null;
  unitDuplex?: (boolean | null)[];
  upperFloorMode?: UpperFloorMode | null;
  special?: FloorSpecial | null;
  unitLayout?: UnitLayout | null;
  unitArea?: number | null;
  spanLevels?: number | null;
  bedsPerRoom?: number | null;
  dsq?: DsqMode | null;
  houseStyle?: HouseStyle | null;
  houseStoreys?: number | null;
  unitCode?: string;
  unitPlans?: {
    layout?: UnitLayout | null;
    features?: UnitFeature[];
    kitchen?: KitchenType | null;
    baths?: number | null;
    ensuites?: number | null;
  }[];
}

export interface PropertyBlock {
  _id: string;
  name: string;
  order: number;
  rentOverride: number | null;
  purpose?: PropertyPurpose | null;
  duplex?: boolean;
  numbering?: NumberingStyle;
  kind?: BlockKind;
  unitPrefix?: string;
  floors: PropertyFloor[];
}

export interface FloorInputPayload {
  /** Existing floor subdocument id (present when editing a saved structure). */
  id?: string;
  level: number;
  label?: string;
  rentOverride?: number | null;
  purpose?: PropertyPurpose | null;
  unitsPerFloor: number;
  unitNames?: string[];
  /** Duplex override: null/undefined inherits from the block-level setting. */
  duplex?: boolean | null;
  /** Per-unit duplex overrides by position; null inherits the floor flag. */
  unitDuplex?: (boolean | null)[];
  /** How duplexes starting on this floor affect the floor above. */
  upperFloorMode?: UpperFloorMode | null;
  /** The block's top level as Penthouse or Rooftop. */
  special?: FloorSpecial | null;
  /** What new units on this floor are (homes), and their size in m². */
  unitLayout?: UnitLayout | null;
  unitArea?: number | null;
  /** Duplexes span 2 floors (default) or 3 (triplex). */
  spanLevels?: number | null;
  /** Hostel rooms: beds per room, each let as its own unit. */
  bedsPerRoom?: number | null;
  /** Servant quarters: none, included with each home, or its own unit. */
  dsq?: DsqMode | null;
  /** Houses blocks: style and storeys of every house. */
  houseStyle?: HouseStyle | null;
  houseStoreys?: number | null;
  /** The floor's own code in unit names ("S" → S1, SA, S01). */
  unitCode?: string;
  /** Each home's type and features by position. */
  unitPlans?: ({
    layout?: UnitLayout | null;
    features?: UnitFeature[];
    kitchen?: KitchenType | null;
    baths?: number | null;
    ensuites?: number | null;
  } | null)[];
}

/** Rent for one type of home. */
export interface LayoutRent {
  layout: UnitLayout;
  rent: number;
}

export interface BlockInputPayload {
  /** Existing block subdocument id (present when editing a saved structure). */
  id?: string;
  name: string;
  rentOverride?: number | null;
  purpose?: PropertyPurpose | null;
  duplex?: boolean;
  /** Letters (1A, GA), door numbers (101, G01) or floor letters (A1, B1). */
  numbering?: NumberingStyle;
  /** A building of floors, or an estate of houses. */
  kind?: BlockKind;
  /** Written before every generated unit name, e.g. "A-". */
  unitPrefix?: string;
  floors: FloorInputPayload[];
}

/**
 * Convert a saved property's blocks into editor payloads, preserving the
 * block/floor subdocument ids so a save reconciles in place instead of
 * recreating units.
 */
export function toBlockPayloads(property: Pick<Property, "blocks">): BlockInputPayload[] {
  return (property.blocks ?? []).map((block) => ({
    id: block._id,
    name: block.name,
    rentOverride: block.rentOverride,
    purpose: block.purpose,
    duplex: block.duplex ?? false,
    numbering: block.numbering ?? "letters",
    kind: block.kind ?? "building",
    unitPrefix: block.unitPrefix ?? "",
    floors: block.floors.map((floor) => ({
      id: floor._id,
      level: floor.level,
      label: floor.label,
      rentOverride: floor.rentOverride,
      purpose: floor.purpose,
      unitsPerFloor: floor.unitsPerFloor,
      duplex: floor.duplex ?? null,
      unitDuplex: floor.unitDuplex ?? [],
      upperFloorMode: floor.upperFloorMode ?? "keep",
      special: floor.special ?? null,
      unitLayout: floor.unitLayout ?? null,
      unitArea: floor.unitArea ?? null,
      spanLevels: floor.spanLevels ?? 2,
      bedsPerRoom: floor.bedsPerRoom ?? 1,
      dsq: floor.dsq ?? "none",
      houseStyle: floor.houseStyle ?? null,
      houseStoreys: floor.houseStoreys ?? null,
      unitCode: floor.unitCode ?? "",
      unitPlans: floor.unitPlans ?? [],
    })),
  }));
}

export interface Property {
  _id: string;
  title: string;
  type: PropertyType;
  location: string;
  country?: HomeCountryCode;
  price: number;
  /** Rent for each type of home (after unit, floor and block rent). */
  layoutRents?: LayoutRent[];
  /** The currency it bills and is priced in (client decision 2026-12-11); missing = KES. */
  currency?: string;
  description: string;
  images: string[];
  amenities: string[];
  status: PropertyStatus;
  dateCompleted?: string | null;
  purpose?: PropertyPurpose;
  ownerId: string;
  caretakerIds: string[];
  custodianIds?: string[];
  beds: number;
  baths: number;
  area: number;
  published: boolean;
  /** Set on a save that asked to publish while the owner is not verified yet. */
  verificationRequired?: boolean;
  /** Find a Home check (owner's view: only what the owner can fix). */
  listingCheck?: {
    status?: "none" | "passed" | "under_review" | "approved" | "rejected";
    reasons?: CheckReason[];
    note?: string;
  };
  blocks: PropertyBlock[];
  /** Units in the property and how many are vacant (added by the list API). */
  unitsTotal?: number;
  unitsVacant?: number;
  unitsByUse?: Partial<Record<string, { total: number; vacant: number }>>;
}

export interface PropertyInput {
  title: string;
  type: PropertyType;
  location: string;
  /** Any country of the phone list (`lib/home-countries`). */
  country?: HomeCountryCode;
  price: number;
  layoutRents?: LayoutRent[];
  /** On create only: the country's currency or USD. Switched later via /currency. */
  currency?: string;
  description?: string;
  images?: string[];
  amenities?: string[];
  status?: PropertyStatus;
  dateCompleted?: string | null;
  purpose?: PropertyPurpose;
  beds?: number;
  baths?: number;
  area?: number;
  caretakerIds?: string[];
  custodianIds?: string[];
  targetOwnerId?: string;
  published?: boolean;
  blocks?: BlockInputPayload[];
}

export interface PropertyFilters {
  ownerId?: string;
  caretakerId?: string;
  status?: PropertyStatus;
  /**
   * The public listing (published, vacant homes) whoever is signed in. Public
   * pages use it: without it an owner or staff member sees only their own homes.
   */
  publicOnly?: boolean;
}

export function useProperties(filters?: PropertyFilters) {
  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (filters?.ownerId) params.set("ownerId", filters.ownerId);
    if (filters?.caretakerId) params.set("caretakerId", filters.caretakerId);
    if (filters?.status) params.set("status", filters.status);
    if (filters?.publicOnly) params.set("scope", "public");
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [filters?.ownerId, filters?.caretakerId, filters?.status, filters?.publicOnly]);

  useEffect(() => {
    let cancelled = false;
    void reload;
    const fetchProperties = async () => {
      setLoading(true);
      try {
        // The list API pages at 10 by default; ask for its maximum (100) so totals
        // and listings aren't cut at the first 10 properties.
        const res = await fetch(`/api/v1/properties${query}${query ? "&" : "?"}limit=100`);
        const json = await res.json();
        if (cancelled) return;
        if (res.ok) {
          setProperties(json.data ?? []);
          setError(null);
        } else {
          setError(json.error || "Failed to fetch properties");
        }
      } catch (err) {
        if (!cancelled) setError(isUserFacingError(err) ? err.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchProperties();
    return () => {
      cancelled = true;
    };
  }, [query, reload]);

  useEffect(() => {
    const onFocus = () => setReload((n) => n + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const refetch = useCallback(() => setReload((n) => n + 1), []);

  return { properties, loading, error, refetch };
}

export interface PropertyUnit {
  _id: string;
  name: string;
  letter?: string;
  floorLevel: number;
  floorLabel?: string;
  blockName: string;
  rent: number | null;
  beds: number;
  baths: number;
  area: number;
  status: string;
  layout?: UnitLayout | null;
  hasDsq?: boolean;
  houseStyle?: HouseStyle | null;
  storeys?: number | null;
  spanFloors?: number;
  /** Rent through the full chain (unit, floor, block, type, property), from the server. */
  effectiveRent?: number;
  features?: UnitFeature[];
  kitchen?: KitchenType | null;
  ensuites?: number;
  photos?: string[];
  /** The approved broker this unit is listed by (one per unit), if any. */
  broker?: { name: string; shareCode?: string } | null;
}

export interface PropertyDetail extends Property {
  units: PropertyUnit[];
}

/**
 * Fetches a single property together with its vacant units for the public
 * property page. Unit details are loaded separately when a user expands the
 * unit list; the initial property response stays compact.
 */
export function useProperty(id?: string) {
  const [property, setProperty] = useState<PropertyDetail | null>(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!id) {
      setProperty(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    void reload;
    const fetchProperty = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/v1/properties/${id}?includeUnits=0`);
        const json = await res.json();
        if (cancelled) return;
        if (res.ok) {
          setProperty(json.data as PropertyDetail);
          setError(null);
        } else {
          setProperty(null);
          setError(json.error || "Failed to fetch property");
        }
      } catch (err) {
        if (!cancelled) {
          setProperty(null);
          setError(isUserFacingError(err) ? err.message : "Network error");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchProperty();
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  const refetch = useCallback(() => setReload((n) => n + 1), []);
  const units = property?.units ?? [];

  return { property, units, loading, error, refetch };
}

export function usePropertyMutations() {
  const [pending, setPending] = useState(false);

  const createProperty = async (input: PropertyInput): Promise<Property> => {
    setPending(true);
    try {
      const res = await fetch("/api/v1/properties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to create property");
      }
      return json.data as Property;
    } finally {
      setPending(false);
    }
  };

  const updateProperty = async (id: string, input: Partial<PropertyInput>): Promise<Property> => {
    setPending(true);
    try {
      const res = await fetch(`/api/v1/properties/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to update property");
      }
      // Saved, but not published until the owner is verified (decision 2026-12-03).
      return {
        ...(json.data as Property),
        verificationRequired: Boolean(json.verificationRequired),
      };
    } finally {
      setPending(false);
    }
  };

  const updateStructure = async (id: string, blocks: BlockInputPayload[]): Promise<Property> => {
    setPending(true);
    try {
      const res = await fetch(`/api/v1/properties/${id}/structure`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blocks }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to update property structure");
      }
      return json.data as Property;
    } finally {
      setPending(false);
    }
  };

  const deleteProperty = async (id: string): Promise<void> => {
    setPending(true);
    try {
      const res = await fetch(`/api/v1/properties/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to delete property");
      }
    } finally {
      setPending(false);
    }
  };

  return { createProperty, updateProperty, updateStructure, deleteProperty, pending };
}
