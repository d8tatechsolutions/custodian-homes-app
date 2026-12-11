"use client";

import { Bath, BedDouble, Home, MapPin, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { NewDevelopments } from "@/components/developments/NewDevelopments";
import { T } from "@/components/i18n/T";
import { MarketingShell } from "@/components/MarketingShell";
import { PriceHint } from "@/components/money/PriceHint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useVisitorCurrency } from "@/hooks/use-visitor-currency";
import { formatMoney, inCurrency } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import type { SaleCard } from "@/lib/sales";

/**
 * The Marketplace: homes for sale, from owners on the platform and from
 * brokers (client decision 2026-12-02). Homes for rent are on Find a Home.
 */
export default function MarketplacePage() {
  const t = useT();
  const [cards, setCards] = useState<SaleCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [county, setCounty] = useState("");
  const currency = useVisitorCurrency() ?? "KES";
  const [maxPrice, setMaxPrice] = useState<number | "">("");

  useEffect(() => {
    let ignore = false;
    setLoading(true);
    setFailed(false);
    // Read by the retry button; changing it fetches again.
    void attempt;
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (county.trim()) params.set("county", county.trim());
    if (maxPrice !== "" && Number(maxPrice) > 0) {
      params.set("maxPrice", String(maxPrice));
      params.set("currency", currency);
    }
    const timer = setTimeout(() => {
      fetch(`/api/v1/marketplace/sales?${params.toString()}`)
        .then((res) => {
          if (!res.ok) throw new Error("Could not load homes for sale");
          return res.json();
        })
        .then((data) => {
          if (ignore) return;
          setCards(data.data ?? []);
          setLoading(false);
        })
        .catch(() => {
          if (ignore) return;
          setCards([]);
          setFailed(true);
          setLoading(false);
        });
    }, 250);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [search, county, maxPrice, currency, attempt]);

  const filtered = Boolean(search.trim() || county.trim() || maxPrice !== "");

  return (
    <MarketingShell>
      <div className="container py-10">
        <div className="mb-8 max-w-3xl">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">
            <Home className="h-3.5 w-3.5" />
            <T>{"Homes for sale"}</T>
          </div>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight md:text-5xl">
            <T>{"Find a home to buy."}</T>
          </h1>
          <p className="mt-2 text-muted-foreground md:text-lg">
            <T>
              {
                "Houses, apartments and whole buildings for sale by their owners and by verified brokers, each checked by our team. Looking to rent? See Find a Home."
              }
            </T>
          </p>
        </div>

        <NewDevelopments />

        <div className="mb-8 grid gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm md:grid-cols-3">
          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label={t("Search by title or area")}
              placeholder={t("Search by title or area...")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Input
            aria-label={t("County")}
            placeholder={t("County...")}
            value={county}
            onChange={(e) => setCounty(e.target.value)}
          />
          <Input
            aria-label={inCurrency(t("Max price (KES)"), currency)}
            type="number"
            inputMode="numeric"
            min={0}
            placeholder={inCurrency(t("Max price (KES)"), currency)}
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value ? Number(e.target.value) : "")}
          />
        </div>

        {loading ? (
          <div className="py-20 text-center text-muted-foreground">
            <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <T>{"Loading homes for sale..."}</T>
          </div>
        ) : failed ? (
          <div className="rounded-2xl border border-dashed border-border px-4 py-16 text-center">
            <h3 className="text-lg font-semibold">
              <T>{"We couldn't load the marketplace"}</T>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>{"Check your connection and try again."}</T>
            </p>
            <Button variant="outline" className="mt-4" onClick={() => setAttempt((n) => n + 1)}>
              <T>{"Try again"}</T>
            </Button>
          </div>
        ) : cards.length === 0 && !filtered ? (
          <div className="rounded-2xl border border-dashed border-border px-4 py-16 text-center">
            <Home className="mx-auto mb-3 h-10 w-10 text-muted-foreground/60" />
            <h3 className="text-lg font-semibold">
              <T>{"No homes for sale yet"}</T>
            </h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              <T>
                {
                  "New homes are added often, so check back soon. Looking to rent? Browse every available home on Find a Home."
                }
              </T>
            </p>
            <Button asChild variant="outline" className="mt-4">
              <Link href="/properties">
                <T>{"Find a Home"}</T>
              </Link>
            </Button>
          </div>
        ) : cards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border px-4 py-20 text-center">
            <SlidersHorizontal className="mx-auto mb-3 h-10 w-10 text-muted-foreground/60" />
            <h3 className="text-lg font-semibold">
              <T>{"No homes match"}</T>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>{"Try adjusting your search criteria or clearing filters."}</T>
            </p>
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => {
                setSearch("");
                setCounty("");
                setMaxPrice("");
              }}
            >
              <T>{"Reset Filters"}</T>
            </Button>
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((item) => (
              <Link key={`${item.source}-${item.id}`} href={item.href} className="group block">
                <div className="overflow-hidden rounded-2xl border border-border bg-card transition-all duration-300 hover:-translate-y-1 hover:shadow-lg">
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                    {/* biome-ignore lint/performance/noImgElement: uploaded listing photos */}
                    <img
                      src={item.photo || "/images/property-1.jpg"}
                      alt={item.title}
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      loading="lazy"
                    />
                    <Badge className="absolute left-3 top-3 bg-background/90 text-foreground backdrop-blur-md">
                      {t("For sale")}
                    </Badge>
                    <Badge className="absolute right-3 top-3 max-w-[60%] truncate bg-primary text-primary-foreground">
                      {formatMoney(item.price, item.currency)}
                    </Badge>
                  </div>
                  <div className="p-5">
                    <p className="truncate text-xs font-medium uppercase tracking-wider text-primary">
                      {item.listedBy
                        ? t("Listed by {name}", { name: item.listedBy })
                        : t("Listed by owner")}
                    </p>
                    <h3 className="mt-1 line-clamp-1 text-lg font-semibold tracking-tight text-foreground group-hover:text-primary">
                      {item.title}
                    </h3>
                    <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {item.area}, {item.county}
                      </span>
                    </div>
                    <PriceHint
                      amount={item.price}
                      currency={item.currency}
                      className="mt-1 block"
                    />
                    <div className="mt-4 flex items-center gap-4 border-t border-border pt-4 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <BedDouble className="h-4 w-4 text-foreground/70" />
                        {t("{n} bed", { n: item.bedrooms })}
                      </span>
                      <span className="flex items-center gap-1">
                        <Bath className="h-4 w-4 text-foreground/70" />
                        {t("{n} bath", { n: item.bathrooms })}
                      </span>
                      {item.propertyType ? (
                        <span className="ml-auto truncate font-medium text-foreground/80">
                          {item.propertyType}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </MarketingShell>
  );
}
