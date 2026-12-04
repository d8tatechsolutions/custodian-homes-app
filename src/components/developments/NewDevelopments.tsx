"use client";

import { Building, MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatKES } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isOptimizableImage } from "@/lib/image-hosts";

interface Card {
  id: string;
  name: string;
  location: string;
  photo: string;
  expectedCompletion: string | null;
  completed: boolean;
  fromPrice: number | null;
  available: number;
  total: number;
}

/** New developments on the Marketplace (decision 2026-12-03). Hidden when there are none. */
export function NewDevelopments() {
  const t = useT();
  const [cards, setCards] = useState<Card[]>([]);

  useEffect(() => {
    let ignore = false;
    fetch("/api/v1/marketplace/developments")
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((json) => {
        if (!ignore) setCards(Array.isArray(json.data) ? json.data : []);
      })
      .catch(() => undefined);
    return () => {
      ignore = true;
    };
  }, []);

  if (cards.length === 0) return null;
  return (
    <section className="mb-10" aria-labelledby="new-developments">
      <h2
        id="new-developments"
        className="mb-4 flex items-center gap-2 font-display text-2xl font-semibold"
      >
        <Building className="h-5 w-5 text-primary" />
        <T>{"New developments"}</T>
      </h2>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Link
            key={c.id}
            href={`/marketplace/developments/${c.id}`}
            className="group overflow-hidden rounded-2xl border border-border bg-card shadow-soft transition-shadow hover:shadow-elevated"
          >
            <div className="relative aspect-[4/3] bg-muted">
              {c.photo ? (
                <Image
                  src={c.photo}
                  alt={c.name}
                  fill
                  sizes="(max-width: 640px) 100vw, 33vw"
                  className="object-cover"
                  unoptimized={!isOptimizableImage(c.photo)}
                />
              ) : null}
              <Badge className="absolute left-3 top-3 rounded-full bg-primary text-primary-foreground">
                <T>{c.completed ? "Ready to move in" : "New development"}</T>
              </Badge>
            </div>
            <div className="space-y-1 p-4">
              <h3 className="font-display text-lg font-semibold group-hover:text-primary">
                {c.name}
              </h3>
              <p className="flex items-center gap-1 text-sm text-muted-foreground">
                <MapPin className="h-3.5 w-3.5" />
                {c.location}
              </p>
              <p className="text-sm">
                {c.fromPrice !== null
                  ? t("From {price}", { price: formatKES(c.fromPrice) })
                  : t("All units reserved")}
                {" · "}
                {t("{available} of {total} available", {
                  available: String(c.available),
                  total: String(c.total),
                })}
              </p>
              {c.expectedCompletion && !c.completed ? (
                <p className="text-xs text-muted-foreground">
                  {t("Completion {date}", { date: formatDate(c.expectedCompletion) })}
                </p>
              ) : null}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
