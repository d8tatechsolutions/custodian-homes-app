"use client";

import { Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { MarketplaceBrokerListings } from "@/components/brokers/MarketplaceBrokerListings";
import { T } from "@/components/i18n/T";
import { MarketingShell } from "@/components/MarketingShell";
import { PropertyCard } from "@/components/PropertyCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { VacantUnitsBrowser } from "@/components/units/VacantUnitsBrowser";
import type { Property } from "@/data/properties";
import { useReleaseFlags } from "@/hooks/use-fx";
import { useProperties } from "@/hooks/use-properties";
import { usePropertyTypes } from "@/hooks/use-property-types";
import { usePublicRates, useVisitorCurrency } from "@/hooks/use-visitor-currency";
import { convertMoney, currencyOf, formatMoney } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";

/** The top of the price slider (KES): no limit. */
const MAX_PRICE = 250000;

const Properties = () => {
  const [view, setView] = useState<"buildings" | "units">("buildings");
  const { flags } = useReleaseFlags();
  const t = useT();
  // "?view=units" (links from unit pages) opens the Units tab.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "units") setView("units");
  }, []);

  // Buildings state
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [maxPrice, setMaxPrice] = useState(MAX_PRICE);
  const { properties: apiProperties } = useProperties({ publicOnly: true });
  const { types: propertyTypes } = usePropertyTypes();
  const typeFilters = useMemo(
    () => [
      { key: "all", label: "All" },
      ...propertyTypes.map((t) => ({ key: t.key, label: t.label })),
    ],
    [propertyTypes],
  );
  const properties: Property[] = useMemo(
    () => apiProperties.map((p) => ({ ...p, id: p._id })),
    [apiProperties],
  );
  const mine = useVisitorCurrency();
  const quote = usePublicRates(
    (mine !== null && mine !== "KES") || properties.some((p) => currencyOf(p.currency) !== "KES"),
  );
  const filtered = useMemo(
    () =>
      properties.filter((p) => {
        if (type !== "all" && p.type !== type) return false;
        // The slider is in KES; at its top there is no limit. A price whose
        // rate is not known is kept rather than hidden.
        if (maxPrice < MAX_PRICE) {
          const kes = convertMoney(p.price, p.currency, "KES", quote?.rates);
          if (kes !== null && kes > maxPrice) return false;
        }
        if (q && !`${p.title} ${p.location}`.toLowerCase().includes(q.toLowerCase())) return false;
        return true;
      }),
    [properties, q, type, maxPrice, quote],
  );
  const shownMax =
    mine && mine !== "KES" ? convertMoney(maxPrice, "KES", mine, quote?.rates) : null;
  const maxLabel = `${shownMax === null ? formatMoney(maxPrice, "KES") : `≈ ${formatMoney(shownMax, mine)}`}${maxPrice >= MAX_PRICE ? "+" : ""}`;

  return (
    <MarketingShell>
      <div className="container py-10">
        <div className="mb-6 max-w-3xl">
          <p className="text-sm font-medium uppercase tracking-widest text-primary">
            {t("Browse")}
          </p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight md:text-5xl">
            {t("Find your next home.")}
          </h1>
          <p className="mt-2 text-muted-foreground md:text-lg">
            {t("Browse buildings or drill down to individual units.")}
          </p>
          {flags.brokerBids && (
            <p className="mt-2 text-sm">
              <Link href="/marketplace" className="font-medium text-primary hover:underline">
                {t("Looking to buy? See homes for sale on the Marketplace")} →
              </Link>
            </p>
          )}
        </div>

        <div className="mb-6 inline-flex rounded-full border border-border bg-card p-1">
          <button
            type="button"
            onClick={() => setView("buildings")}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition-all ${
              view === "buildings"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("Buildings")}
          </button>
          <button
            type="button"
            onClick={() => setView("units")}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition-all ${
              view === "units"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("Units")}
          </button>
        </div>

        {view === "buildings" ? (
          <div className="grid gap-8 lg:grid-cols-12">
            <aside className="lg:col-span-3">
              <div className="sticky top-24 space-y-6 rounded-2xl border border-border bg-card p-5 shadow-soft">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <SlidersHorizontal className="h-4 w-4 text-primary" /> <T>{"Filters"}</T>
                </div>

                <div>
                  <span className="mb-2 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    <T>{"Search"}</T>
                  </span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder={t("Location or name")}
                      className="pl-9"
                    />
                  </div>
                </div>

                <div>
                  <span className="mb-2 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    <T>{"Type"}</T>
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {typeFilters.map((t) => (
                      <button
                        type="button"
                        key={t.key}
                        onClick={() => setType(t.key)}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium capitalize transition-all ${
                          type === t.key
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <T>{t.label ?? ""}</T>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      <T>{"Max price"}</T>
                    </span>
                    <span className="text-sm font-semibold">{maxLabel}</span>
                  </div>
                  <Slider
                    value={[maxPrice]}
                    onValueChange={(v) => setMaxPrice(v[0])}
                    min={10000}
                    max={MAX_PRICE}
                    step={5000}
                  />
                </div>

                <Button
                  variant="outline"
                  type="button"
                  className="w-full rounded-full"
                  onClick={() => {
                    setQ("");
                    setType("all");
                    setMaxPrice(MAX_PRICE);
                  }}
                >
                  <T>{"Reset filters"}</T>
                </Button>
              </div>
            </aside>

            <div className="lg:col-span-9">
              <p className="mb-4 text-sm text-muted-foreground">
                {filtered.length} <T>{"of"}</T> {properties.length} <T>{"match."}</T>
              </p>
              {filtered.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-card p-12 text-center">
                  <p className="font-display text-xl">
                    <T>{"No matches found"}</T>
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    <T>{"Try widening your filters."}</T>
                  </p>
                </div>
              ) : (
                <div className="grid gap-8 sm:grid-cols-2 xl:grid-cols-3">
                  {filtered.map((p) => (
                    <PropertyCard showRelation key={p.id} property={p} />
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <VacantUnitsBrowser typeFilters={typeFilters} />
        )}
        {/* Brokers' own homes for rent (decision 2026-12-02: rentals live here). */}
        <MarketplaceBrokerListings
          search={view === "buildings" ? q : ""}
          maxPrice={view === "buildings" && maxPrice < MAX_PRICE ? maxPrice : ""}
        />
      </div>
    </MarketingShell>
  );
};

export default Properties;
