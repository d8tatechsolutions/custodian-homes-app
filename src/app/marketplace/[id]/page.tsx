"use client";

import {
  ArrowLeft,
  Bath,
  BedDouble,
  Check,
  CheckCircle2,
  DoorOpen,
  MapPin,
  Maximize2,
  Share2,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ListingSourceLabel } from "@/components/brokers/ListingSourceLabel";
import { T } from "@/components/i18n/T";
import { MarketingShell } from "@/components/MarketingShell";
import { PriceHint } from "@/components/money/PriceHint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { formatMoney, inCurrency } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import { isOptimizableImage } from "@/lib/image-hosts";
import type { PublicListingProjection } from "@/lib/listings";
import { isUserFacingError } from "@/lib/public-error";
import { isHomeSeeker } from "@/lib/roles";

export default function ListingDetailPage() {
  const t = useT();
  const { id } = useParams();
  const listingIdOrShareCode = typeof id === "string" ? id : "";
  const [listing, setListing] = useState<PublicListingProjection | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [applyForm, setApplyForm] = useState({ name: "", email: "", phone: "", message: "" });
  const { user } = useAuth();
  const { toast } = useToast();
  const router = useRouter();

  const touchTokenKey = listing ? `attribution-touch:${listing.id}` : "";
  // Broker share links carry a `brk_` code (in the path or as ?ref=).
  const [sharedByBroker, setSharedByBroker] = useState(false);
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref") ?? "";
    setSharedByBroker(String(id ?? "").startsWith("brk_") || ref.startsWith("brk_"));
  }, [id]);

  useEffect(() => {
    if (!listing) return;
    const shareCode =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("ref") || ""
        : "";
    if (!shareCode) return;

    fetch("/api/v1/attribution/touch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shareCode, unitId: listing.unit.id }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.data?.valid && data.data.touchToken) {
          sessionStorage.setItem(`attribution-touch:${listing.id}`, data.data.touchToken);
        }
      })
      .catch(() => {
        // A failed touch capture must not block browsing.
      });
  }, [listing]);

  useEffect(() => {
    if (!listingIdOrShareCode) return;
    setLoading(true);

    fetch(`/api/v1/marketplace/listings/${listingIdOrShareCode}`)
      .then((res) => {
        if (!res.ok) throw new Error("Listing not found");
        return res.json();
      })
      .then((data) => {
        setListing(data.listing);
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, [listingIdOrShareCode]);

  const copyShareLink = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast({
        title: t("Link copied!"),
        description: t("Listing share URL copied to clipboard."),
      });
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleApply = async () => {
    if (!listing) return;
    if (!user) {
      router.push("/auth");
      return;
    }

    setSubmitting(true);
    try {
      const referralCode =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("ref") || ""
          : "";
      const touchToken = touchTokenKey
        ? sessionStorage.getItem(touchTokenKey) || undefined
        : undefined;
      const res = await fetch("/api/v1/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: listing.property.id,
          unitId: listing.unit.id,
          unitName: listing.unit.name,
          name: user.name || "",
          email: user.email || "",
          listingId: listing.id,
          shareCode: referralCode || listing.publisher?.shareCode || undefined,
          touchToken,
          message:
            applyForm.message || `Application for Unit ${listing.unit.name} (${listing.headline})`,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to submit application");
      }

      toast({
        title: t("Application submitted!"),
        // The property's own team decides; a broker only brings clients.
        description: t("The property manager has received your tenancy application."),
      });
      setApplyOpen(false);
    } catch (err) {
      toast({
        title: t("Submission failed"),
        description: t(isUserFacingError(err) ? err.message : "Could not submit application."),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <MarketingShell>
        <div className="py-24 text-center">
          <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-muted-foreground">
            <T>{"Loading unit listing..."}</T>
          </p>
        </div>
      </MarketingShell>
    );
  }

  if (!listing) {
    return (
      <MarketingShell>
        <div className="container py-24 text-center">
          <h2 className="text-2xl font-bold">
            <T>{"Listing Unavailable"}</T>
          </h2>
          <p className="mt-2 text-muted-foreground">
            <T>{"This unit listing may have been leased, paused, or withdrawn."}</T>
          </p>
          <Button asChild className="mt-6">
            <Link href="/properties?view=units">
              <T>{"Browse Other Units"}</T>
            </Link>
          </Button>
        </div>
      </MarketingShell>
    );
  }

  const images = listing.media?.length
    ? listing.media.map((m) => m.url)
    : ["/images/property-1.jpg"];

  return (
    <MarketingShell>
      <div className="container py-8">
        <Link
          href="/properties?view=units"
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          <T>{"Back to Find a Home"}</T>
        </Link>

        {/* Header */}
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-primary border-primary/20">
                <T>{"Unit"}</T> {listing.unit.name}
              </Badge>
              <Badge variant="secondary" className="capitalize">
                {listing.property.type}
              </Badge>
            </div>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
              {listing.headline}
            </h1>
            <div className="mt-2 flex items-center gap-2 text-muted-foreground">
              <MapPin className="h-4 w-4 text-primary" />
              <span>
                {listing.property.title} — {listing.property.location}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={copyShareLink}>
              {copied ? (
                <Check className="mr-1.5 h-4 w-4 text-emerald-500" />
              ) : (
                <Share2 className="mr-1.5 h-4 w-4" />
              )}
              <T>{copied ? "Copied" : "Share"}</T>
            </Button>
          </div>
        </div>

        {/* Gallery */}
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <div className="relative aspect-[16/10] overflow-hidden rounded-2xl md:col-span-2">
            <Image
              src={images[0]}
              unoptimized={!isOptimizableImage(images[0])}
              alt={listing.headline}
              fill
              priority
              className="object-cover"
            />
          </div>
          <div className="grid grid-rows-2 gap-4">
            {images.slice(1, 3).map((img, i) => (
              <div key={i} className="relative aspect-[16/10] overflow-hidden rounded-2xl">
                <Image
                  src={img}
                  unoptimized={!isOptimizableImage(img)}
                  alt=""
                  fill
                  className="object-cover"
                />
              </div>
            ))}
            {images.length <= 1 && (
              <div className="flex items-center justify-center rounded-2xl border border-dashed bg-muted text-xs text-muted-foreground">
                <T>{"More photos coming soon"}</T>
              </div>
            )}
          </div>
        </div>

        {/* Layout: Main Specs + Sticky Sidebar */}
        <div className="mt-10 grid gap-8 lg:grid-cols-12">
          <div className="space-y-8 lg:col-span-8">
            {/* Quick Specs */}
            <div className="grid grid-cols-2 gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <BedDouble className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    <T>{"Bedrooms"}</T>
                  </p>
                  <p className="font-semibold text-foreground">
                    {listing.unit.beds} <T>{"Beds"}</T>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Bath className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    <T>{"Bathrooms"}</T>
                  </p>
                  <p className="font-semibold text-foreground">
                    {listing.unit.baths} <T>{"Baths"}</T>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <DoorOpen className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    <T>{"Floor"}</T>
                  </p>
                  <p className="font-semibold text-foreground">
                    {listing.unit.floorLabel || `Level ${listing.unit.floorLevel}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Maximize2 className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    <T>{"Area"}</T>
                  </p>
                  <p className="font-semibold text-foreground">
                    {listing.unit.area ? `${listing.unit.area} m²` : "Standard"}
                  </p>
                </div>
              </div>
            </div>

            {/* Description */}
            <div className="space-y-3">
              <h2 className="text-xl font-bold">
                <T>{"About this Unit"}</T>
              </h2>
              <p className="whitespace-pre-line text-muted-foreground leading-relaxed">
                {listing.description || "Spacious, comfortable unit available for lease."}
              </p>
            </div>

            {/* Amenities */}
            {listing.amenities?.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-xl font-bold">
                  <T>{"Amenities & Features"}</T>
                </h2>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {listing.amenities.map((amenity) => (
                    <div
                      key={amenity}
                      className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-sm"
                    >
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      <span>{amenity}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Pricing & Application Card */}
          <div className="lg:col-span-4">
            <div className="sticky top-24 rounded-2xl border border-border bg-card p-6 shadow-soft">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <T>{"Asking Rent"}</T>
              </p>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-3xl font-bold text-foreground">
                  {formatMoney(listing.askingRent, listing.currency)}
                </span>
                <span className="text-sm text-muted-foreground">
                  <T>{"/ month"}</T>
                </span>
              </div>
              <PriceHint amount={listing.askingRent} currency={listing.currency} />
              <ListingSourceLabel
                broker={sharedByBroker}
                brokerName={listing.broker?.name}
                className="mt-2 block"
              />

              <div className="mt-6 space-y-3 border-t border-border pt-4 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>
                    <T>{"Service Charge"}</T>
                  </span>
                  <span className="font-medium text-foreground">
                    {formatMoney(listing.serviceCharge, listing.currency)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>
                    <T>{"Security Deposit"}</T>
                  </span>
                  <span className="font-medium text-foreground">
                    {inCurrency(
                      t(
                        listing.depositMonths === 1
                          ? "1 month (KES {amount})"
                          : "{n} months (KES {amount})",
                        {
                          n: listing.depositMonths,
                          amount: (listing.askingRent * listing.depositMonths).toLocaleString(),
                        },
                      ),
                      listing.currency,
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>
                    <T>{"Minimum Stay"}</T>
                  </span>
                  <span className="font-medium text-foreground">
                    {listing.minimumStayMonths} <T>{"month"}</T>
                    {listing.minimumStayMonths > 1 ? "s" : ""}
                  </span>
                </div>
              </div>

              {/* Only members and tenants (and signed-out visitors, sent to sign in) can apply. */}
              {user && !isHomeSeeker(user.role) ? (
                <p className="mt-6 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                  <T>{"Only member and tenant accounts can apply for a home."}</T>
                </p>
              ) : (
                <Dialog open={applyOpen} onOpenChange={setApplyOpen}>
                  <DialogTrigger asChild>
                    <Button className="mt-6 w-full" size="lg">
                      <T>{"Apply for this Unit"}</T>
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>
                        <T>{"Apply for Unit"}</T> {listing.unit.name}
                      </DialogTitle>
                      <DialogDescription>
                        <T>{"Submit your application directly to the property administration."}</T>
                      </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-2">
                      <div className="space-y-1">
                        <Label>
                          <T>{"Introduction Note / Message"}</T>
                        </Label>
                        <Textarea
                          rows={3}
                          placeholder={t("Tell the landlord when you'd like to move in...")}
                          value={applyForm.message}
                          onChange={(e) =>
                            setApplyForm((prev) => ({ ...prev, message: e.target.value }))
                          }
                        />
                      </div>
                    </div>

                    <DialogFooter>
                      <Button
                        variant="outline"
                        onClick={() => setApplyOpen(false)}
                        disabled={submitting}
                      >
                        <T>{"Cancel"}</T>
                      </Button>
                      <Button onClick={handleApply} disabled={submitting}>
                        <T>{submitting ? "Submitting..." : "Submit Application"}</T>
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              )}

              <p className="mt-4 text-center text-xs text-muted-foreground">
                <T>{"Verified Vacant Unit • Secure Application Flow"}</T>
              </p>
            </div>
          </div>
        </div>
      </div>
    </MarketingShell>
  );
}
