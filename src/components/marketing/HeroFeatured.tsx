"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";

interface Featured {
  _id: string;
  title: string;
  location: string;
  unitsTotal?: number;
  unitsVacant?: number;
}

/**
 * The newest published, vacant home, on the hero photo. Hidden until it loads
 * and when there is none, so the page never shows a made-up listing.
 */
export function HeroFeatured() {
  const [home, setHome] = useState<Featured | null>(null);
  const t = useT();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/properties?scope=public&limit=1")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { data?: Featured[] } | null) => {
        const first = body?.data?.[0];
        if (!cancelled && first?._id) setHome(first);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!home) return null;
  const total = home.unitsTotal ?? 0;
  const detail =
    total > 0
      ? `${home.location} · ${t(total === 1 ? "{vacant} of {total} unit vacant" : "{vacant} of {total} units vacant", { vacant: home.unitsVacant ?? 0, total })}`
      : home.location;

  return (
    <div className="absolute bottom-5 left-5 right-5 rounded-2xl bg-background/95 p-4 shadow-elevated backdrop-blur animate-in fade-in duration-500 motion-reduce:animate-none">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl gradient-warm text-primary-foreground">
          <span className="font-display text-lg font-bold">C</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-muted-foreground">{t("Newest listing")}</div>
          <div className="truncate font-medium">{home.title}</div>
          <div className="truncate text-xs text-muted-foreground">{detail}</div>
        </div>
        <Link
          href={`/properties/${home._id}`}
          className="shrink-0 rounded-full bg-foreground px-3 py-1.5 text-xs font-medium text-background"
        >
          {t("View")}
        </Link>
      </div>
    </div>
  );
}
