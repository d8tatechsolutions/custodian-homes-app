"use client";

import { ArrowLeft, Bath, BedDouble, Loader2, MapPin, Ruler } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { MarketingShell } from "@/components/MarketingShell";
import { EnquiryForm } from "@/components/marketplace/EnquiryForm";
import { PhotoGallery } from "@/components/marketplace/PhotoGallery";
import { PriceHint } from "@/components/money/PriceHint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import type { PublicSaleListing } from "@/lib/sales";

/** An owner's home for sale (client decision 2026-12-02: the Marketplace is for buying). */
function SaleListingView() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  // A broker's share link carries `?ref=`; the enquiry then credits that broker.
  const ref = (useSearchParams().get("ref") ?? "").slice(0, 40);
  const [listing, setListing] = useState<PublicSaleListing | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

  useEffect(() => {
    fetch(`/api/v1/marketplace/sales/${id}`)
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const j = await r.json();
        setListing(j.data);
        setState("ready");
      })
      .catch(() => setState("missing"));
  }, [id]);

  if (state === "loading") {
    return (
      <div className="container flex items-center gap-2 py-20 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading…"}</T>
      </div>
    );
  }
  if (state === "missing" || !listing) {
    return (
      <div className="container py-20 text-center">
        <h1 className="font-display text-2xl font-semibold">
          <T>{"This home is no longer for sale"}</T>
        </h1>
        <p className="mt-2 text-muted-foreground">
          <T>{"It may have been sold or taken off the Marketplace."}</T>
        </p>
        <Button asChild className="mt-6 rounded-full">
          <Link href="/marketplace">
            <T>{"See homes for sale"}</T>
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="container py-8">
      <Link
        href="/marketplace"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> <T>{"Marketplace"}</T>
      </Link>
      <div className="mt-6 grid gap-8 lg:grid-cols-12">
        <div className="min-w-0 space-y-6 lg:col-span-8">
          <PhotoGallery photos={listing.photos} alt={listing.title} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{t("For sale")}</Badge>
              <Badge variant="outline">
                {t(listing.wholeProperty ? "Whole property" : "One unit")}
              </Badge>
              {listing.propertyType ? (
                <Badge variant="outline">{listing.propertyType}</Badge>
              ) : null}
            </div>
            <h1 className="mt-3 break-words font-display text-3xl font-semibold tracking-tight">
              {listing.title}
            </h1>
            <p className="mt-2 flex items-center gap-1.5 text-muted-foreground">
              <MapPin className="h-4 w-4 shrink-0" /> {listing.area}, {listing.county}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {listing.listedBy
                ? t("Listed by {name} · checked by Custodian Homes", { name: listing.listedBy })
                : t("Offered by the owner · checked by Custodian Homes")}
            </p>
          </div>
          <div className="flex flex-wrap gap-6 rounded-2xl border border-border p-4 text-sm">
            <span className="flex items-center gap-1.5">
              <BedDouble className="h-4 w-4" /> {t("{n} bedrooms", { n: listing.bedrooms })}
            </span>
            <span className="flex items-center gap-1.5">
              <Bath className="h-4 w-4" /> {t("{n} bathrooms", { n: listing.bathrooms })}
            </span>
            {listing.sizeSqm ? (
              <span className="flex items-center gap-1.5">
                <Ruler className="h-4 w-4" /> {listing.sizeSqm} m²
              </span>
            ) : null}
          </div>
          {listing.description ? (
            <p className="whitespace-pre-wrap break-words leading-relaxed">{listing.description}</p>
          ) : null}
          {listing.amenities.length > 0 ? (
            <div>
              <h2 className="font-semibold">
                <T>{"Amenities"}</T>
              </h2>
              <ul className="mt-3 flex flex-wrap gap-2">
                {listing.amenities.map((a) => (
                  <li key={a} className="rounded-full border border-border px-3 py-1 text-sm">
                    {a}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <aside className="lg:col-span-4">
          <div className="sticky top-24 space-y-5 rounded-2xl border border-border bg-card p-6 shadow-soft">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <T>{"Asking price"}</T>
              </p>
              <p className="mt-1 break-words text-3xl font-bold">
                {formatMoney(listing.price, listing.currency)}
              </p>
              <PriceHint amount={listing.price} currency={listing.currency} />
            </div>
            <EnquiryForm
              endpoint={`/api/v1/marketplace/sales/${id}/enquiry`}
              heading="Ask about buying this home"
              sentText={
                listing.listedBy
                  ? "Thanks — the broker or the owner will contact you shortly."
                  : "Thanks — the owner will contact you shortly."
              }
              privacyText="Your details go only to the seller."
              extra={ref ? { ref } : undefined}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function SaleListingPage() {
  return (
    <MarketingShell>
      <Suspense fallback={null}>
        <SaleListingView />
      </Suspense>
    </MarketingShell>
  );
}
