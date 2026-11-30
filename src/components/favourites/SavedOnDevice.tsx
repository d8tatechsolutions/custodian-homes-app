"use client";

import { Heart } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PropertyCard } from "@/components/PropertyCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Property } from "@/data/properties";
import { useAuth } from "@/hooks/use-auth";
import {
  type DeviceSaves,
  deviceSavesSnapshot,
  removeDeviceSaves,
  setDeviceSaved,
  subscribeDeviceSaves,
} from "@/lib/device-saves";
import { formatKES } from "@/lib/format";
import { statusLabel } from "@/lib/status-labels";

interface SavedProperty {
  _id: string;
  title: string;
  type: Property["type"];
  location: string;
  price: number;
  description: string;
  images: string[];
  amenities: string[];
  status: Property["status"];
  published: boolean;
  beds: number;
  baths: number;
  area: number;
  unitsTotal?: number;
  unitsVacant?: number;
}

interface SavedUnit {
  _id: string;
  name: string;
  blockName?: string;
  floorLevel?: number;
  floorLabel?: string;
  status: "available" | "occupied" | "maintenance";
  rent: number | null;
  beds: number;
  baths: number;
  area: number;
  property: { _id: string; title: string; location: string; price: number };
}

interface Lookup {
  properties: SavedProperty[];
  units: SavedUnit[];
  missing: DeviceSaves;
}

const toCardProperty = (p: SavedProperty): Property => ({
  id: p._id,
  title: p.title,
  type: p.type,
  location: p.location,
  price: p.price,
  description: p.description,
  images: p.images?.length ? p.images : ["/images/property-1.jpg"],
  amenities: p.amenities ?? [],
  status: p.status,
  published: p.published,
  ownerId: "",
  caretakerIds: [],
  beds: p.beds,
  baths: p.baths,
  area: p.area,
  unitsTotal: p.unitsTotal,
  unitsVacant: p.unitsVacant,
});

const statusClass: Record<SavedUnit["status"], string> = {
  available: "bg-success/15 text-success border-success/30",
  occupied: "bg-muted text-muted-foreground border-border",
  maintenance: "bg-warning/15 text-warning border-warning/40",
};

/** The Saved page: homes and units saved on this device (signed-out saves). */
export function SavedOnDevice() {
  const { user, loading: authLoading } = useAuth();
  const snapshot = useSyncExternalStore(subscribeDeviceSaves, deviceSavesSnapshot, () => "");
  const saves = useMemo<DeviceSaves | null>(
    () => (snapshot ? (JSON.parse(snapshot) as DeviceSaves) : null),
    [snapshot],
  );
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasSaves = Boolean(saves && (saves.properties.length > 0 || saves.units.length > 0));

  useEffect(() => {
    if (!saves || !hasSaves) {
      setLookup(null);
      return;
    }
    let cancelled = false;
    fetch("/api/v1/saved/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ propertyIds: saves.properties, unitIds: saves.units }),
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load your saved homes");
        if (!cancelled) {
          setLookup(body.data as Lookup);
          setError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Could not load your saved homes");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [saves, hasSaves]);

  // Removing one hides it at once; the lookup only refreshes the details.
  const properties = (lookup?.properties ?? []).filter((p) => saves?.properties.includes(p._id));
  const units = (lookup?.units ?? []).filter((u) => saves?.units.includes(u._id));
  const missingCount =
    (lookup?.missing.properties.filter((id) => saves?.properties.includes(id)).length ?? 0) +
    (lookup?.missing.units.filter((id) => saves?.units.includes(id)).length ?? 0);
  const loading = saves === null || (hasSaves && lookup === null && error === null);

  return (
    <section className="container py-10 md:py-14">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl md:text-4xl">Saved homes</h1>
        <p className="mt-2 text-muted-foreground">
          Homes and units you saved on this device. Tap the heart on any listing to add one.
        </p>
      </div>

      {!authLoading && (
        <div className="mt-6 rounded-2xl border border-border bg-card p-4 text-sm shadow-soft sm:flex sm:items-center sm:justify-between sm:gap-4">
          {!user ? (
            <>
              <p className="text-muted-foreground">
                These are kept in this browser only. Sign in with a tenant account to keep them on
                all your devices.
              </p>
              <Button asChild size="sm" className="mt-3 w-full rounded-full sm:mt-0 sm:w-auto">
                <Link href="/auth">Sign in</Link>
              </Button>
            </>
          ) : user.role === "tenant" ? (
            <>
              <p className="text-muted-foreground">
                Your saved homes are kept in your account, on your Favourites page.
              </p>
              <Button asChild size="sm" className="mt-3 w-full rounded-full sm:mt-0 sm:w-auto">
                <Link href="/dashboard/tenant/favourites">Open Favourites</Link>
              </Button>
            </>
          ) : (
            <p className="text-muted-foreground">
              These are kept on this device only. Saved homes are added to an account only when a
              tenant signs in.
            </p>
          )}
        </div>
      )}

      <div className="mt-8">
        {loading ? (
          <p className="text-muted-foreground">Loading saved homes...</p>
        ) : error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : !hasSaves ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
            <Heart className="mx-auto h-8 w-8 text-muted-foreground" />
            <h2 className="mt-3 font-display text-xl">Nothing saved on this device</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Tap the heart on a home or unit to keep it here.
            </p>
            <Button asChild variant="outline" className="mt-4 rounded-full">
              <Link href="/properties">Find a home</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-10">
            {properties.length > 0 && (
              <div>
                <h2 className="font-display text-xl">Homes</h2>
                <div className="mt-4 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
                  {properties.map((p) => (
                    <div key={p._id}>
                      <PropertyCard property={toCardProperty(p)} showFavouriteButton={false} />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="mt-2 w-full rounded-full"
                        onClick={() => setDeviceSaved("properties", p._id, false)}
                      >
                        <Heart className="fill-current text-destructive" /> Remove from saved
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {units.length > 0 && (
              <div>
                <h2 className="font-display text-xl">Units</h2>
                <div className="mt-4 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
                  {units.map((unit) => (
                    <div
                      key={unit._id}
                      className="rounded-2xl border border-border bg-card p-5 shadow-soft"
                    >
                      <h3 className="font-display text-lg font-semibold">Unit {unit.name}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {unit.blockName ? `Block ${unit.blockName} · ` : ""}
                        {unit.floorLabel ? unit.floorLabel : `Floor ${unit.floorLevel ?? 0}`}
                      </p>
                      <Link
                        href={`/properties/${unit.property._id}`}
                        className="mt-2 block text-sm font-medium text-primary hover:underline"
                      >
                        {unit.property.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">{unit.property.location}</p>
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                        <Badge
                          variant="outline"
                          className={`rounded-full ${statusClass[unit.status] ?? ""}`}
                        >
                          {statusLabel(unit.status)}
                        </Badge>
                        <span className="text-sm font-medium">
                          {formatKES(unit.rent ?? unit.property.price)}
                          <span className="text-xs font-normal text-muted-foreground">
                            {" "}
                            / month
                          </span>
                        </span>
                      </div>
                      <div className="mt-4 grid gap-2 sm:grid-cols-2">
                        <Button asChild size="sm" variant="outline" className="rounded-full">
                          <Link href={`/properties/${unit.property._id}`}>View</Link>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="rounded-full"
                          onClick={() => setDeviceSaved("units", unit._id, false)}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {missingCount > 0 && lookup && (
              <div className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground sm:flex sm:items-center sm:justify-between sm:gap-4">
                <p>
                  {missingCount === 1
                    ? "1 saved home or unit is not listed right now."
                    : `${missingCount} saved homes or units are not listed right now.`}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3 w-full rounded-full sm:mt-0 sm:w-auto"
                  onClick={() => removeDeviceSaves(lookup.missing)}
                >
                  Remove them
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
