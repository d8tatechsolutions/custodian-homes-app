"use client";

import { Heart } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { PropertyCard } from "@/components/PropertyCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UnitFavoriteButton } from "@/components/units/UnitFavoriteButton";
import type { DashNavItem } from "@/config/dashboardNav";
import type { Property } from "@/data/properties";
import { useAccountSavesVersion } from "@/hooks/use-device-saved";
import { formatMoney } from "@/lib/currency";
import { blockLabel, floorName } from "@/lib/floor-names";

import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface FavouriteProperty {
  _id: string;
  title: string;
  type: Property["type"];
  location: string;
  price: number;
  currency?: string;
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
  unitsByUse?: Partial<Record<string, { total: number; vacant: number }>>;
}

interface FavouriteUnit {
  _id: string;
  name: string;
  blockName: string;
  floorLevel: number;
  floorLabel?: string;
  status: "available" | "occupied" | "maintenance";
  rent: number | null;
  effectiveRent?: number;
  beds: number;
  baths: number;
  area: number;
  property: {
    _id: string;
    title: string;
    location: string;
    price: number;
    currency?: string;
    images: string[];
  };
}

type Tab = "properties" | "units";

const toCardProperty = (property: FavouriteProperty): Property => ({
  id: property._id,
  title: property.title,
  type: property.type,
  location: property.location,
  price: property.price,
  currency: property.currency,
  description: property.description,
  images: property.images?.length ? property.images : ["/images/property-1.jpg"],
  amenities: property.amenities ?? [],
  status: property.status,
  published: property.published,
  ownerId: "",
  caretakerIds: [],
  beds: property.beds,
  baths: property.baths,
  area: property.area,
  unitsTotal: property.unitsTotal,
  unitsVacant: property.unitsVacant,
  unitsByUse: property.unitsByUse,
});

const statusClass: Record<FavouriteUnit["status"], string> = {
  available: "bg-success/15 text-success border-success/30",
  occupied: "bg-muted text-muted-foreground border-border",
  maintenance: "bg-warning/15 text-warning border-warning/40",
};

/** Saved homes and units on the account: tenants and members (decision 2026-12-03). */
export function AccountFavourites({ roleName, nav }: { roleName: string; nav: DashNavItem[] }) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("properties");
  const [properties, setProperties] = useState<FavouriteProperty[]>([]);
  const [propertyLoading, setPropertyLoading] = useState(true);
  const [propertyError, setPropertyError] = useState<string | null>(null);
  const [propertyPage, setPropertyPage] = useState(1);
  const [propertyTotalPages, setPropertyTotalPages] = useState(0);
  const [units, setUnits] = useState<FavouriteUnit[]>([]);
  const [unitLoading, setUnitLoading] = useState(true);
  const [unitError, setUnitError] = useState<string | null>(null);
  const [unitPage, setUnitPage] = useState(1);
  const [unitTotalPages, setUnitTotalPages] = useState(0);
  // Homes saved on this device before signing in are added to the account; reload when that lands.
  const accountVersion = useAccountSavesVersion();

  useEffect(() => {
    void accountVersion; // fetch again after device saves join the account
    let cancelled = false;
    setPropertyLoading(true);
    fetch(`/api/v1/favourites?page=${propertyPage}&limit=12`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load favourites");
        if (!cancelled) {
          setProperties(body.data as FavouriteProperty[]);
          setPropertyTotalPages(body.pagination.totalPages);
          setPropertyError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setPropertyError(isUserFacingError(cause) ? cause.message : "Could not load favourites");
        }
      })
      .finally(() => {
        if (!cancelled) setPropertyLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [propertyPage, accountVersion]);

  useEffect(() => {
    void accountVersion; // fetch again after device saves join the account
    if (tab !== "units") return;
    let cancelled = false;
    setUnitLoading(true);
    fetch(`/api/v1/favourites/units?page=${unitPage}&limit=12`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load unit favourites");
        if (!cancelled) {
          setUnits(body.data as FavouriteUnit[]);
          setUnitTotalPages(body.pagination.totalPages);
          setUnitError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setUnitError(isUserFacingError(cause) ? cause.message : "Could not load unit favourites");
        }
      })
      .finally(() => {
        if (!cancelled) setUnitLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tab, unitPage, accountVersion]);

  return (
    <DashboardShell
      roleName={roleName}
      nav={nav}
      title={t("My favourites")}
      subtitle="The homes and units you have saved for later."
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
          <TabsList>
            <TabsTrigger value="properties">
              <T>{"Properties"}</T>
            </TabsTrigger>
            <TabsTrigger value="units">
              <T>{"Units"}</T>
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <p className="text-sm text-muted-foreground">
          <T>{"You will get an in-app notification when a saved unit becomes available."}</T>
        </p>
      </div>

      {tab === "properties" ? (
        <>
          {propertyLoading ? (
            <p className="text-muted-foreground">
              <T>{"Loading favourites..."}</T>
            </p>
          ) : propertyError ? (
            <p role="alert" className="text-destructive">
              {propertyError}
            </p>
          ) : properties.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
              <Heart className="mx-auto h-8 w-8 text-muted-foreground" />
              <h2 className="mt-3 font-display text-xl">
                <T>{"No favourite properties yet"}</T>
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                <T>{"Save a home with the heart button and it will be waiting here."}</T>
              </p>
            </div>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              {properties.map((property) => (
                <PropertyCard
                  key={property._id}
                  property={toCardProperty(property)}
                  showFavouriteButton
                  onFavouriteChange={(favourited) => {
                    if (!favourited) {
                      setProperties((current) =>
                        current.filter((saved) => saved._id !== property._id),
                      );
                    }
                  }}
                />
              ))}
            </div>
          )}
          {!propertyLoading && propertyTotalPages > 1 && (
            <div className="mt-8 flex items-center justify-center gap-4">
              <Button
                variant="outline"
                disabled={propertyPage <= 1}
                onClick={() => setPropertyPage((current) => current - 1)}
              >
                <T>{"Previous"}</T>
              </Button>
              <span className="text-sm text-muted-foreground">
                <T>{"Page"}</T> {propertyPage} <T>{"of"}</T> {propertyTotalPages}
              </span>
              <Button
                variant="outline"
                disabled={propertyPage >= propertyTotalPages}
                onClick={() => setPropertyPage((current) => current + 1)}
              >
                <T>{"Next"}</T>
              </Button>
            </div>
          )}
        </>
      ) : unitLoading ? (
        <p className="text-muted-foreground">
          <T>{"Loading saved units..."}</T>
        </p>
      ) : unitError ? (
        <p role="alert" className="text-destructive">
          {unitError}
        </p>
      ) : units.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
          <Heart className="mx-auto h-8 w-8 text-muted-foreground" />
          <h2 className="mt-3 font-display text-xl">
            <T>{"No saved units yet"}</T>
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            <T>{"Save a specific unit and you will be notified when it becomes available."}</T>
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {units.map((unit) => (
              <div
                key={unit._id}
                className="rounded-2xl border border-border bg-card p-5 shadow-soft"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold">
                      <T>{"Unit"}</T> {unit.name}
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {unit.blockName ? `${blockLabel(unit.blockName)} · ` : ""}
                      <T>{floorName(unit.floorLevel, unit.floorLabel) ?? ""}</T>
                    </p>
                    <Link
                      href={`/properties/${unit.property._id}`}
                      className="mt-2 block text-sm font-medium text-primary hover:underline"
                    >
                      {unit.property.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">{unit.property.location}</p>
                  </div>
                  <UnitFavoriteButton
                    unitId={unit._id}
                    onChange={(favourited) => {
                      if (!favourited) {
                        setUnits((current) => current.filter((saved) => saved._id !== unit._id));
                      }
                    }}
                  />
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                  <Badge
                    variant="outline"
                    className={`rounded-full capitalize ${statusClass[unit.status]}`}
                  >
                    <T>{unit.status ?? ""}</T>
                  </Badge>
                  <span className="text-sm font-medium">
                    {formatMoney(
                      unit.effectiveRent ?? unit.rent ?? unit.property.price,
                      unit.property.currency,
                    )}
                    <span className="text-xs font-normal text-muted-foreground">
                      {" "}
                      <T>{"/ month"}</T>
                    </span>
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
                  <span>
                    {unit.beds} <T>{"bed"}</T>
                  </span>
                  <span>
                    {unit.baths} <T>{"bath"}</T>
                  </span>
                  <span>{unit.area} m²</span>
                </div>

                <Button asChild size="sm" variant="outline" className="mt-4 w-full rounded-full">
                  <Link href={`/properties/${unit.property._id}`}>
                    <T>{unit.status === "available" ? "View and request" : "View property"}</T>
                  </Link>
                </Button>
              </div>
            ))}
          </div>
          {unitTotalPages > 1 && (
            <div className="mt-8 flex items-center justify-center gap-4">
              <Button
                variant="outline"
                disabled={unitPage <= 1}
                onClick={() => setUnitPage((current) => current - 1)}
              >
                <T>{"Previous"}</T>
              </Button>
              <span className="text-sm text-muted-foreground">
                <T>{"Page"}</T> {unitPage} <T>{"of"}</T> {unitTotalPages}
              </span>
              <Button
                variant="outline"
                disabled={unitPage >= unitTotalPages}
                onClick={() => setUnitPage((current) => current + 1)}
              >
                <T>{"Next"}</T>
              </Button>
            </div>
          )}
        </>
      )}
    </DashboardShell>
  );
}
