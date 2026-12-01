"use client";

import Link from "next/link";
import { useMemo } from "react";
import { PropertyCard } from "@/components/PropertyCard";
import { Button } from "@/components/ui/button";
import { useProperties } from "@/hooks/use-properties";
import { useT } from "@/lib/i18n/client";

/** Up to three real, published, available homes (same source as the Properties page). */
export const PropertyShowcase = () => {
  const { properties, loading } = useProperties({ publicOnly: true });
  const t = useT();
  const featured = useMemo(
    () =>
      properties
        .filter((p) => p.published && p.status === "available")
        .slice(0, 3)
        .map((p) => ({ ...p, id: p._id })),
    [properties],
  );

  return (
    <section className="border-t border-border">
      <div className="container py-20">
        <div className="mb-10 flex items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium uppercase tracking-widest text-primary">
              {t("Featured")}
            </p>
            <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight md:text-5xl">
              {t("Homes worth a closer look")}
            </h2>
          </div>
          <Link
            href="/properties"
            className="hidden items-center gap-1 text-sm font-medium text-foreground hover:text-primary md:inline-flex"
          >
            {t("View all")} <span aria-hidden="true">→</span>
          </Link>
        </div>
        {loading ? (
          <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="aspect-[4/3] animate-pulse rounded-2xl bg-muted" />
            ))}
          </div>
        ) : featured.length > 0 ? (
          <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
            {featured.map((p) => (
              <PropertyCard showRelation key={p.id} property={p} />
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">
            {t("New homes are listed regularly. Browse everything that's available now.")}
          </p>
        )}
        <div className="mt-10 text-center md:hidden">
          <Button asChild variant="outline" className="rounded-full">
            <Link href="/properties">{t("View all properties")}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
};
