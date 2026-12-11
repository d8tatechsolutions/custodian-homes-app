"use client";

import { Bath, BedDouble, MapPin, Maximize2 } from "lucide-react";
import Link from "next/link";
import { PriceHint } from "@/components/money/PriceHint";
import { PropertyCover } from "@/components/property/PropertyCover";
import { PropertyFavoriteButton } from "@/components/property/PropertyFavoriteButton";
import { Badge } from "@/components/ui/badge";
import type { Property } from "@/data/properties";
import { useAuth } from "@/hooks/use-auth";
import { HOME_RELATION_LABELS, useHomeRelation } from "@/hooks/use-my-homes";
import { formatMoney } from "@/lib/currency";
import { type PropertyPurpose, PURPOSE_LABELS } from "@/lib/domain-enums";

import { useT } from "@/lib/i18n/client";
import { statusLabel } from "@/lib/status-labels";
import { cn } from "@/lib/utils";

const statusStyles: Record<Property["status"], string> = {
  available: "bg-success/15 text-success border-success/30",
  occupied: "bg-muted text-muted-foreground border-border",
  maintenance: "bg-warning/15 text-warning border-warning/40",
};

/**
 * The exact number of vacant units (decision 2026-11-30): "4 of 12 units vacant" on
 * public cards; staff cards add occupied and under maintenance when not zero. Nothing for a property
 * without units.
 */
const USE_ORDER: PropertyPurpose[] = [
  "residential",
  "commercial",
  "stall",
  "office",
  "storage",
  "other",
];

function UnitCountsLine({ property }: { property: Property }) {
  const t = useT();
  const total = property.unitsTotal ?? 0;
  if (total === 0) return null;
  const vacant = property.unitsVacant ?? 0;
  const staff = property.unitsOccupied !== undefined;
  // A building with shops or offices too: one count per use, homes first.
  const uses = USE_ORDER.filter((use) => (property.unitsByUse?.[use]?.total ?? 0) > 0);
  if (uses.length > 1 || (uses.length === 1 && uses[0] !== "residential")) {
    return (
      <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {uses.map((use) => {
          const c = property.unitsByUse?.[use] ?? { total: 0, vacant: 0 };
          return (
            <li key={use} className="flex items-center gap-1.5">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${c.vacant > 0 ? "bg-success" : "bg-muted-foreground/40"}`}
                aria-hidden="true"
              />
              <span>
                <span className="font-medium">{t(PURPOSE_LABELS[use])}:</span>{" "}
                <span className="font-semibold">{c.vacant}</span>
                <span className="text-muted-foreground">
                  {" "}
                  {t(c.total === 1 ? "of {total} vacant" : "of {total} vacant", { total: c.total })}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
        <span>
          <span className="font-semibold">{vacant}</span>
          <span className="text-muted-foreground">
            {" "}
            {t(total === 1 ? "of {total} unit vacant" : "of {total} units vacant", { total })}
          </span>
        </span>
      </span>
      {staff && (
        <>
          {(property.unitsOccupied ?? 0) > 0 && (
            <span className="text-muted-foreground">
              {t("{count} occupied", { count: property.unitsOccupied ?? 0 })}
            </span>
          )}
          {(property.unitsMaintenance ?? 0) > 0 && (
            <span className="text-muted-foreground">
              {t("{count} under maintenance", { count: property.unitsMaintenance ?? 0 })}
            </span>
          )}
        </>
      )}
    </p>
  );
}

export const PropertyCard = ({
  property,
  showFavouriteButton,
  onFavouriteChange,
  href,
  showRelation = false,
}: {
  property: Property;
  showFavouriteButton?: boolean;
  onFavouriteChange?: (favourited: boolean) => void;
  /** Where the card opens; defaults to the public listing page. */
  href?: string;
  /** Public lists: label homes the signed-in person owns, manages or lives in. */
  showRelation?: boolean;
}) => {
  const t = useT();
  const { user } = useAuth();
  const relation = useHomeRelation(showRelation ? property.id : undefined);
  // A property manager's portfolio holds owners' properties too (decision 2026-12-03).
  const managedForOwner =
    !showRelation &&
    user?.role === "admin" &&
    Boolean(property.ownerId) &&
    property.ownerId !== user.id;
  const canFavourite = property.published && property.status === "available";
  return (
    <article className="group relative">
      {(showFavouriteButton ?? canFavourite) && (
        <div className="absolute right-3 top-3 z-20">
          <PropertyFavoriteButton
            propertyId={property.id}
            canAdd={canFavourite}
            onChange={onFavouriteChange}
          />
        </div>
      )}
      <Link href={href ?? `/properties/${property.id}`} className="block">
        <div className="relative overflow-hidden rounded-2xl bg-muted shadow-soft transition-all duration-500 hover:shadow-elevated">
          <div className="relative aspect-[4/3] overflow-hidden">
            <PropertyCover
              images={property.images}
              title={property.title}
              sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
              imageClassName="transition-transform duration-700 ease-out group-hover:scale-105"
            />
          </div>
          {/* Stacked, so the owner action buttons on the right never cover a badge. */}
          <div className="absolute left-4 top-4 z-10 flex flex-col items-start gap-1.5">
            <Badge
              variant="outline"
              className={cn(
                "rounded-full border bg-background/90 backdrop-blur",
                statusStyles[property.status],
              )}
            >
              {t(statusLabel(property.status))}
            </Badge>
            {relation && (
              <Badge className="rounded-full border-transparent bg-primary text-primary-foreground shadow-soft">
                {t(HOME_RELATION_LABELS[relation])}
              </Badge>
            )}
            {managedForOwner && (
              <Badge className="rounded-full border-transparent bg-primary text-primary-foreground shadow-soft">
                {t("Managed by you")}
              </Badge>
            )}
            {!property.published && (
              <Badge
                variant="outline"
                className="rounded-full border border-border bg-background/90 text-muted-foreground backdrop-blur"
              >
                {t(
                  property.listingCheck?.status === "under_review" ? "Under review" : "Unpublished",
                )}
              </Badge>
            )}
          </div>
          <div className="absolute bottom-4 right-4 rounded-full bg-background/95 px-3 py-1.5 text-sm font-semibold shadow-soft backdrop-blur">
            {formatMoney(property.price, property.currency)}
            <span className="text-muted-foreground">{t("/mo")}</span>
          </div>
        </div>
        <div className="mt-4 space-y-2">
          <PriceHint amount={property.price} currency={property.currency} className="block" />
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-display text-lg font-semibold leading-snug tracking-tight transition-colors group-hover:text-primary">
              {property.title}
            </h3>
            <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-medium capitalize text-muted-foreground">
              {property.type}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" />
            <span>{property.location}</span>
          </div>
          <UnitCountsLine property={property} />
          <div className="flex items-center gap-4 pt-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <BedDouble className="h-3.5 w-3.5" />
              {property.beds}
            </span>
            <span className="flex items-center gap-1">
              <Bath className="h-3.5 w-3.5" />
              {property.baths}
            </span>
            {property.area > 0 && (
              <span className="flex items-center gap-1">
                <Maximize2 className="h-3.5 w-3.5" />
                {property.area}m²
              </span>
            )}
          </div>
        </div>
      </Link>
    </article>
  );
};
