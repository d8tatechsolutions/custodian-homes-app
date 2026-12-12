"use client";

import { Bath, BedDouble, MapPin, Maximize2, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PriceHint } from "@/components/money/PriceHint";
import { PropertyCover } from "@/components/property/PropertyCover";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HOME_RELATION_LABELS, useHomeRelation } from "@/hooks/use-my-homes";
import { useVisitorCurrency } from "@/hooks/use-visitor-currency";
import {
  HOME_LAYOUTS,
  type HouseStyle,
  KITCHEN_LABELS,
  KITCHEN_TYPES,
  type KitchenType,
  UNIT_LAYOUT_LABELS,
  type UnitFeature,
  type UnitLayout,
  unitDetailLabels,
  unitKindLabel,
} from "@/lib/building";
import { formatMoney, inCurrency } from "@/lib/currency";
import { purposeLabel } from "@/lib/domain-enums";
import { blockLabel, floorName } from "@/lib/floor-names";
import { useT } from "@/lib/i18n/client";

const PAGE_SIZE = 18;

export interface VacantUnit {
  id: string;
  name: string;
  blockName: string;
  floorLevel: number;
  floorLabel: string;
  rent: number;
  /** The property's currency; missing = KES. */
  currency?: string;
  beds: number;
  baths: number;
  area: number;
  purpose: string;
  layout: UnitLayout | null;
  hasDsq: boolean;
  houseStyle: HouseStyle | null;
  storeys: number | null;
  spanFloors: number;
  features?: UnitFeature[];
  kitchen?: KitchenType | null;
  ensuites?: number;
  /** The home's own first photo, if it has one. */
  photo?: string | null;
  property: { id: string; title: string; location: string; type: string; image: string | null };
  /** The approved broker this unit is listed by, if any. */
  broker?: { name: string } | null;
}

function UnitCard({ unit }: { unit: VacantUnit }) {
  const t = useT();
  const relation = useHomeRelation(unit.property.id);
  const kind = unitKindLabel(unit, t);
  const details = unitDetailLabels(unit, t);
  const cover = unit.photo ?? unit.property.image;
  const where = [
    unit.blockName ? blockLabel(unit.blockName) : "",
    unit.houseStyle ? "" : floorName(unit.floorLevel, unit.floorLabel, null, t),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Link href={`/properties/${unit.property.id}`} className="group block">
      <article className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft transition-all duration-300 hover:-translate-y-0.5 hover:shadow-elevated">
        <div className="relative aspect-[16/10] overflow-hidden bg-muted">
          <PropertyCover
            images={cover ? [cover] : []}
            title={unit.property.title}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            imageClassName="transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute left-3 top-3 flex flex-col items-start gap-1.5">
            <Badge className="rounded-full border-transparent bg-background/90 text-foreground backdrop-blur">
              {unit.houseStyle ? unit.name : t("Unit {name}", { name: unit.name })}
            </Badge>
            {relation && (
              <Badge className="rounded-full border-transparent bg-primary text-primary-foreground">
                {t(HOME_RELATION_LABELS[relation])}
              </Badge>
            )}
          </div>
          <div className="absolute bottom-3 right-3 rounded-full bg-background/95 px-3 py-1.5 text-sm font-semibold shadow-soft backdrop-blur">
            {formatMoney(unit.rent, unit.currency)}
            <span className="text-muted-foreground">{t("/mo")}</span>
          </div>
        </div>
        <div className="space-y-1.5 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-primary">
            {unit.property.title}
          </p>
          <PriceHint amount={unit.rent} currency={unit.currency} className="block" />
          {kind && <h3 className="font-semibold leading-snug">{kind}</h3>}
          {details.length > 0 && (
            <p className="text-xs text-muted-foreground">{details.join(" · ")}</p>
          )}
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{unit.property.location}</span>
          </p>
          {unit.broker?.name && (
            <p className="text-[11px] text-muted-foreground">
              {t("Listed by {name}", { name: unit.broker.name })}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
            {unit.purpose !== "residential" && <span>{t(purposeLabel(unit.purpose))}</span>}
            {unit.beds > 0 && (
              <span className="flex items-center gap-1">
                <BedDouble className="h-3.5 w-3.5" /> {t("{n} bed", { n: unit.beds })}
              </span>
            )}
            {unit.baths > 0 && (
              <span className="flex items-center gap-1">
                <Bath className="h-3.5 w-3.5" /> {t("{n} bath", { n: unit.baths })}
              </span>
            )}
            {unit.area > 0 && (
              <span className="flex items-center gap-1">
                <Maximize2 className="h-3.5 w-3.5" /> {unit.area} m²
              </span>
            )}
            {where && <span className="ml-auto font-medium text-foreground/80">{where}</span>}
          </div>
        </div>
      </article>
    </Link>
  );
}

/**
 * Find a Home → Units: every vacant unit in a published building, with the
 * same filters people expect (building or area, type, rent, bedrooms).
 */
export function VacantUnitsBrowser({
  typeFilters,
}: {
  typeFilters: { key: string; label: string }[];
}) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const currency = useVisitorCurrency() ?? "KES";
  const [maxRent, setMaxRent] = useState("");
  const [beds, setBeds] = useState("all");
  const [homeType, setHomeType] = useState("all");
  const [kitchen, setKitchen] = useState("all");
  const [balcony, setBalcony] = useState("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ units: VacantUnit[]; total: number; totalPages: number }>({
    units: [],
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: back to page 1 when a filter changes
  useEffect(() => {
    setPage(1);
  }, [search, type, maxRent, beds, homeType, kitchen, balcony]);

  useEffect(() => {
    let ignore = false;
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (search.trim()) params.set("search", search.trim());
    if (type !== "all") params.set("type", type);
    if (maxRent && Number(maxRent) > 0) {
      params.set("maxRent", maxRent);
      params.set("currency", currency);
    }
    if (beds !== "all") params.set("beds", beds);
    if (homeType !== "all") params.set("layout", homeType);
    if (kitchen !== "all") params.set("kitchen", kitchen);
    if (balcony === "yes") params.set("balcony", "1");
    // Wait for typing to pause before asking the server.
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      fetch(`/api/v1/units/vacant?${params.toString()}`)
        .then(async (res) => {
          if (!res.ok) throw new Error("failed");
          return res.json();
        })
        .then((body) => {
          if (ignore) return;
          setData({
            units: Array.isArray(body.units) ? body.units : [],
            total: Number(body.total) || 0,
            totalPages: Number(body.totalPages) || 0,
          });
          setLoading(false);
        })
        .catch(() => {
          if (ignore) return;
          setError(t("Could not load units"));
          setLoading(false);
        });
    }, 250);
    return () => {
      ignore = true;
      window.clearTimeout(timer);
    };
  }, [search, type, maxRent, currency, beds, homeType, kitchen, balcony, page, t]);

  const reset = () => {
    setSearch("");
    setType("all");
    setMaxRent("");
    setBeds("all");
    setHomeType("all");
    setKitchen("all");
    setBalcony("all");
  };

  return (
    <>
      <div className="mb-6 grid gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label={t("Search building, area or unit")}
            placeholder={t("Search building, area or unit")}
            maxLength={100}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger aria-label={t("Property type")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {typeFilters.map((f) => (
              <SelectItem key={f.key} value={f.key}>
                {f.key === "all" ? t("All types") : f.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          aria-label={inCurrency(t("Max rent (KES)"), currency)}
          placeholder={inCurrency(t("Max rent (KES)"), currency)}
          value={maxRent}
          onChange={(e) => setMaxRent(e.target.value)}
        />
        <Select value={beds} onValueChange={setBeds}>
          <SelectTrigger aria-label={t("Bedrooms")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Any bedrooms")}</SelectItem>
            {[1, 2, 3, 4].map((n) => (
              <SelectItem key={n} value={String(n)}>
                {t("{n}+ bedrooms", { n })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={homeType} onValueChange={setHomeType}>
          <SelectTrigger aria-label={t("Type of home")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Any type of home")}</SelectItem>
            {HOME_LAYOUTS.map((l) => (
              <SelectItem key={l} value={l}>
                {t(UNIT_LAYOUT_LABELS[l])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={kitchen} onValueChange={setKitchen}>
          <SelectTrigger aria-label={t("Kitchen")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Any kitchen")}</SelectItem>
            {KITCHEN_TYPES.map((k) => (
              <SelectItem key={k} value={k}>
                {t(KITCHEN_LABELS[k])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={balcony} onValueChange={setBalcony}>
          <SelectTrigger aria-label={t("Balcony")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Balcony or not")}</SelectItem>
            <SelectItem value="yes">{t("With a balcony")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {loading ? t("Loading units…") : t("{n} vacant units", { n: data.total })}
        </p>
        <Button variant="outline" size="sm" className="rounded-full" onClick={reset}>
          {t("Reset filters")}
        </Button>
      </div>

      {error ? (
        <div className="rounded-2xl border border-dashed border-border p-12 text-center">
          <p className="font-display text-xl">{error}</p>
          <p className="mt-2 text-sm text-muted-foreground">{t("Please try again.")}</p>
        </div>
      ) : !loading && data.units.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-12 text-center">
          <SlidersHorizontal className="mx-auto mb-3 h-8 w-8 text-muted-foreground/60" />
          <p className="font-display text-xl">{t("No vacant units match")}</p>
          <p className="mt-2 text-sm text-muted-foreground">{t("Try widening your filters.")}</p>
        </div>
      ) : (
        <div
          className={`grid gap-6 sm:grid-cols-2 lg:grid-cols-3 ${loading ? "opacity-60" : ""}`}
          aria-busy={loading}
        >
          {data.units.map((unit) => (
            <UnitCard key={unit.id} unit={unit} />
          ))}
        </div>
      )}

      {data.totalPages > 1 && (
        <div className="mt-8 flex items-center justify-center gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {t("Previous")}
          </Button>
          <span className="text-sm text-muted-foreground">
            {t("Page {page} of {pages}", { page, pages: data.totalPages })}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= data.totalPages || loading}
            onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
          >
            {t("Next")}
          </Button>
        </div>
      )}
    </>
  );
}
