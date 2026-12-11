"use client";

import { Bath, BedDouble, MapPin } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { PriceHint } from "@/components/money/PriceHint";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import type { PublicBrokerListing } from "@/types/brokers";

interface Props {
  county?: string;
  maxPrice?: number | "";
  search?: string;
}

/**
 * Brokers' own homes for rent (properties not managed on the platform),
 * shown on Find a Home below the platform's homes and clearly labelled
 * (client decision 2026-12-02: Find a Home is for renting, the Marketplace
 * for buying). Renders nothing when there are none or the release is off.
 */
export function MarketplaceBrokerListings({ county, maxPrice, search }: Props) {
  const t = useT();
  const [rows, setRows] = useState<PublicBrokerListing[]>([]);

  useEffect(() => {
    let ignore = false;
    const params = new URLSearchParams({ purpose: "rent" });
    if (county?.trim()) params.set("county", county.trim());
    if (maxPrice !== "" && maxPrice !== undefined && Number(maxPrice) > 0)
      params.set("maxPrice", String(maxPrice));
    fetch(`/api/v1/marketplace/broker-listings?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => !ignore && setRows(j.data ?? []))
      .catch(() => !ignore && setRows([]));
    return () => {
      ignore = true;
    };
  }, [county, maxPrice]);

  const needle = (search ?? "").trim().toLowerCase();
  const visible = needle
    ? rows.filter((r) =>
        `${r.title} ${r.area} ${r.county} ${r.propertyType}`.toLowerCase().includes(needle),
      )
    : rows;
  if (visible.length === 0) return null;

  return (
    <section className="mt-14 space-y-5" aria-labelledby="broker-listings-heading">
      <div>
        <h2
          id="broker-listings-heading"
          className="font-display text-2xl font-semibold tracking-tight"
        >
          <T>{"From brokers"}</T>
        </h2>
        <p className="text-sm text-muted-foreground">
          <T>
            {
              "Homes for rent marketed by verified brokers and checked by our team. Enquiries go to the broker."
            }
          </T>
        </p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((item) => (
          <Link key={item.id} href={`/marketplace/broker/${item.id}`} className="group block">
            <div className="overflow-hidden rounded-2xl border border-border bg-card transition-all duration-300 hover:-translate-y-1 hover:shadow-lg">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                {item.photos[0] ? (
                  // biome-ignore lint/performance/noImgElement: broker-uploaded photos from the upload CDN
                  <img
                    src={item.photos[0]}
                    alt={item.title}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    loading="lazy"
                  />
                ) : null}
                <Badge className="absolute left-3 top-3 bg-background/90 text-foreground backdrop-blur-md">
                  {t("For rent")}
                </Badge>
                <Badge className="absolute right-3 top-3 bg-primary text-primary-foreground">
                  {formatMoney(item.price, item.currency)}
                  <span className="text-xs font-normal">
                    <T>{"/mo"}</T>
                  </span>
                </Badge>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium uppercase tracking-wider text-primary">
                  {t("Listed by {name}", { name: item.listedBy })}
                </p>
                <h3 className="mt-1 line-clamp-1 text-lg font-semibold tracking-tight group-hover:text-primary">
                  {item.title}
                </h3>
                <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {item.area}, {item.county}
                  </span>
                </div>
                <PriceHint amount={item.price} currency={item.currency} className="mt-1 block" />
                <div className="mt-4 flex items-center gap-4 border-t border-border pt-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <BedDouble className="h-4 w-4 text-foreground/70" />{" "}
                    {t("{n} bed", { n: item.bedrooms })}
                  </span>
                  <span className="flex items-center gap-1">
                    <Bath className="h-4 w-4 text-foreground/70" />{" "}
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
    </section>
  );
}
