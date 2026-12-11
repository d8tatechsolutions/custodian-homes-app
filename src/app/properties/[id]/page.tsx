"use client";

import {
  ArrowLeft,
  Bath,
  BedDouble,
  CalendarClock,
  Check,
  MapPin,
  Maximize2,
  Send,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { T } from "@/components/i18n/T";
import { MarketingShell } from "@/components/MarketingShell";
import { PriceHint } from "@/components/money/PriceHint";
import { PropertyMap } from "@/components/PropertyMap";
import { ClaimPropertyCard } from "@/components/property/ClaimPropertyCard";
import { PropertyFavoriteButton } from "@/components/property/PropertyFavoriteButton";
import { PropertyLightbox } from "@/components/property/PropertyLightbox";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { UnitFavoriteButton } from "@/components/units/UnitFavoriteButton";
import { ScheduleVisitDialog } from "@/components/visits/ScheduleVisitDialog";
import { useApplicationMutations, useApplications } from "@/hooks/use-applications";
import { useAuth } from "@/hooks/use-auth";
import { HOME_RELATION_LABELS, useHomeRelation } from "@/hooks/use-my-homes";
import { type PropertyUnit, useProperty } from "@/hooks/use-properties";
import { useToast } from "@/hooks/use-toast";
import { unitDetailLabels, unitKindLabel } from "@/lib/building";
import { formatMoney } from "@/lib/currency";
import { purposeLabel } from "@/lib/domain-enums";
import { blockLabel, defaultFloorName, floorName } from "@/lib/floor-names";

import { useT } from "@/lib/i18n/client";
import { isOptimizableImage } from "@/lib/image-hosts";
import { isUserFacingError } from "@/lib/public-error";
import { roleRoute } from "@/lib/role-routes";
import { isHomeSeeker } from "@/lib/roles";
import { applicationFormSchema } from "@/lib/schemas/application";
import { statusLabel } from "@/lib/status-labels";

const PropertyDetails = () => {
  const { id } = useParams();
  const propertyId = typeof id === "string" ? id : undefined;
  const { property, loading } = useProperty(propertyId);
  const [active, setActive] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const { toast } = useToast();
  const { user } = useAuth();
  const t = useT();
  const relation = useHomeRelation(propertyId);
  const userId = user?.id;
  const router = useRouter();
  const { create } = useApplicationMutations();
  const { applications } = useApplications(undefined, { enabled: isHomeSeeker(user?.role) });
  const [open, setOpen] = useState(false);
  // Visit booking: undefined = closed, null = the whole building (no units).
  const [visitUnit, setVisitUnit] = useState<{ id: string; name: string } | null | undefined>(
    undefined,
  );
  const unitsRef = useRef<HTMLDetailsElement>(null);
  const [selectedUnit, setSelectedUnit] = useState<PropertyUnit | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", message: "" });
  const [errors, setErrors] = useState<{ name?: string; email?: string; message?: string }>({});
  const [unitSummary, setUnitSummary] = useState<{
    totalUnits: number;
    byStatus: { available: number; occupied: number; maintenance: number };
    floors: Array<{
      label: string;
      level: number;
      block: string | null;
      total: number;
      available: number;
      occupied: number;
      maintenance: number;
      use?: string;
    }>;
    parking?: Array<{ block: string | null; level: number; label: string }>;
  } | null>(null);
  const [unitSummaryError, setUnitSummaryError] = useState<string | null>(null);
  const [unitDetailsByProperty, setUnitDetailsByProperty] = useState<
    Record<string, PropertyUnit[]>
  >({});
  const [unitLoadingByProperty, setUnitLoadingByProperty] = useState<Record<string, boolean>>({});
  const [unitErrorsByProperty, setUnitErrorsByProperty] = useState<Record<string, string>>({});
  const unitDetails = propertyId ? (unitDetailsByProperty[propertyId] ?? []) : [];
  const unitsLoaded = Boolean(propertyId && Object.hasOwn(unitDetailsByProperty, propertyId));
  const unitsLoading = Boolean(propertyId && unitLoadingByProperty[propertyId]);
  const unitsError = propertyId ? unitErrorsByProperty[propertyId] : null;

  useEffect(() => {
    if (!propertyId) return;
    let cancelled = false;
    fetch(`/api/v1/properties/${propertyId}/unit-summary`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || t("Could not load unit summary"));
        if (!cancelled) setUnitSummary(body.data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setUnitSummaryError(
            isUserFacingError(error) ? error.message : t("Could not load unit summary"),
          );
        }
      });

    if (userId) {
      fetch(`/api/v1/properties/${propertyId}/view`, { method: "POST" })
        .then(async (response) => {
          const body = await response.json();
          if (!response.ok) {
            throw new Error(body.error || t("Could not update recently viewed homes"));
          }
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            toast({
              title: t("Could not update recently viewed homes"),
              description: isUserFacingError(error) ? error.message : t("Please try again."),
              variant: "destructive",
            });
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [propertyId, userId, toast, t]);

  const loadUnitDetails = async () => {
    if (
      !propertyId ||
      Object.hasOwn(unitDetailsByProperty, propertyId) ||
      unitLoadingByProperty[propertyId]
    ) {
      return;
    }
    const loadingPropertyId = propertyId;
    setUnitLoadingByProperty((current) => ({ ...current, [loadingPropertyId]: true }));
    setUnitErrorsByProperty((current) => {
      const next = { ...current };
      delete next[loadingPropertyId];
      return next;
    });
    try {
      const response = await fetch(`/api/v1/properties/${loadingPropertyId}?includeUnits=all`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || t("Could not load units"));
      setUnitDetailsByProperty((current) => ({
        ...current,
        [loadingPropertyId]: body.data.units ?? [],
      }));
    } catch (error) {
      setUnitErrorsByProperty((current) => ({
        ...current,
        [loadingPropertyId]: isUserFacingError(error) ? error.message : t("Could not load units"),
      }));
    } finally {
      setUnitLoadingByProperty((current) => ({ ...current, [loadingPropertyId]: false }));
    }
  };

  // Prefill the applicant's details whenever the dialog opens, whether it was
  // opened from the general button or a specific unit's "Request" button.
  useEffect(() => {
    if (!open || !isHomeSeeker(user?.role)) return;
    const name = user?.name || "";
    const email = user?.email || "";
    setForm((f) => (f.name === name && f.email === email ? f : { ...f, name, email }));
  }, [open, user?.role, user?.name, user?.email]);

  if (loading) {
    return (
      <MarketingShell>
        <div className="container py-32 text-center">
          <p className="text-muted-foreground">{t("Loading property…")}</p>
        </div>
      </MarketingShell>
    );
  }

  if (!property) {
    return (
      <MarketingShell>
        <div className="container py-32 text-center">
          <h1 className="font-display text-3xl">{t("Property not found")}</h1>
          <Button asChild className="mt-6">
            <Link href="/properties">{t("Back to listings")}</Link>
          </Button>
        </div>
      </MarketingShell>
    );
  }

  const alreadyPending =
    isHomeSeeker(user?.role) && property
      ? applications.some((a) => a.propertyId === property._id && a.status === "pending")
      : false;

  // Only members and tenants (and signed-out visitors, who are asked to sign in) can apply.
  // Owners, staff, brokers and the platform admin browse without the buttons;
  // the server refuses their applications anyway.
  // The tenant who already lives here goes to their home instead of applying.
  const livesHere = relation === "livedIn";
  const canApply = (!user || isHomeSeeker(user.role)) && !livesHere;
  // Only signed-in members and tenants book visits; visitors are sent to sign in first.
  const canVisit =
    (!user || isHomeSeeker(user.role)) &&
    property.status === "available" &&
    Boolean(property.published);
  const startVisit = (unit: { id: string; name: string } | null) => {
    if (!user) {
      router.push(`/auth?from=/properties/${property._id}`);
      return;
    }
    setVisitUnit(unit);
  };
  const hasUnits = (unitSummary?.totalUnits ?? 0) > 0;
  // Owners, the staff who manage it, and the platform admin manage it from here.
  const managePath =
    user &&
    (user.role === "system-admin" ||
      relation === "owned" ||
      (user.role === "admin" && property.ownerId === user.id) ||
      (relation === "managed" && ["admin", "custodian", "caretaker"].includes(user.role)))
      ? `${roleRoute[user.role]}/portfolio/${property._id}/structure`
      : null;

  const gallery = property.images?.length ? property.images : ["/images/property-1.jpg"];
  const safeActive = Math.min(active, gallery.length - 1);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!property) return;

    if (!user) {
      toast({
        title: t("Please sign in"),
        description: t("Sign in or create a free account to apply."),
      });
      router.push(`/auth?from=/properties/${property._id}`);
      return;
    }
    if (!isHomeSeeker(user.role)) {
      toast({
        title: t("Members only"),
        description: t("Only member and tenant accounts can apply for a home."),
        variant: "destructive",
      });
      return;
    }
    if (alreadyPending) {
      toast({
        title: t("Already submitted"),
        description: t("You already have a pending application for this home."),
      });
      return;
    }

    const result = applicationFormSchema.safeParse(form);
    if (!result.success) {
      const fieldErrors: typeof errors = {};
      result.error.issues.forEach((iss) => {
        const key = iss.path[0] as keyof typeof errors;
        if (key && !fieldErrors[key]) fieldErrors[key] = iss.message;
      });
      setErrors(fieldErrors);
      return;
    }

    setSubmitting(true);
    try {
      await create({
        propertyId: property._id,
        unitId: selectedUnit?._id,
        // A unit listed by an approved broker credits them (decisions 2026-12-02).
        ...(selectedUnit?.broker?.shareCode ? { shareCode: selectedUnit.broker.shareCode } : {}),
        name: result.data.name,
        email: result.data.email,
        message: result.data.message,
      });
      toast({
        title: t("Application submitted"),
        description: selectedUnit
          ? t("Your request for unit {unit} at {title} is now pending.", {
              unit: selectedUnit.name,
              title: property.title,
            })
          : t("Your request for {title} is now pending.", { title: property.title }),
      });
      setOpen(false);
      setForm({ name: "", email: "", message: "" });
      setErrors({});
      router.push("/dashboard/tenant/requests");
    } catch (err) {
      toast({
        title: t("Could not submit application"),
        description: isUserFacingError(err) ? err.message : undefined,
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MarketingShell>
      <div className="container py-8">
        <Link
          href="/properties"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> {t("Back to properties")}
        </Link>

        <div className="mt-6 grid gap-10 lg:grid-cols-12">
          {/* Gallery + content */}
          <div className="lg:col-span-8">
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label={t("Open photo gallery")}
              className="group block w-full overflow-hidden rounded-3xl shadow-elevated"
            >
              <div className="aspect-[16/10] bg-muted relative">
                <Image
                  src={gallery[safeActive]}
                  unoptimized={!isOptimizableImage(gallery[safeActive])}
                  alt={property.title}
                  fill
                  sizes="(max-width: 1024px) 100vw, 66vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                />
                {gallery.length > 1 && (
                  <span className="absolute bottom-3 right-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white tabular-nums backdrop-blur">
                    {safeActive + 1} / {gallery.length}
                  </span>
                )}
              </div>
            </button>
            {gallery.length > 1 && (
              <div className="mt-3 grid grid-cols-3 gap-3">
                {gallery.map((img, i) => (
                  <button
                    type="button"
                    key={`${img}-${i}`}
                    onClick={() => setActive(i)}
                    className={`overflow-hidden rounded-xl transition-all ${
                      safeActive === i
                        ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                        : "opacity-70 hover:opacity-100"
                    }`}
                  >
                    <div className="aspect-[4/3] relative">
                      <Image
                        src={img}
                        unoptimized={!isOptimizableImage(img)}
                        alt=""
                        fill
                        className="object-cover"
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-10">
              <Badge variant="outline" className="rounded-full capitalize">
                {property.type}
              </Badge>
              <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight md:text-5xl text-balance">
                {property.title}
              </h1>
              {relation && (
                <Badge className="mt-3 rounded-full border-transparent bg-primary text-primary-foreground">
                  {t(HOME_RELATION_LABELS[relation])}
                </Badge>
              )}
              {property.status === "available" && property.published && (
                <div className="mt-4">
                  <PropertyFavoriteButton propertyId={property._id} />
                </div>
              )}
              <p className="mt-3 inline-flex items-center gap-2 text-muted-foreground">
                <MapPin className="h-4 w-4" /> {property.location}
              </p>

              <div className="mt-6 flex flex-wrap gap-6 text-sm">
                <span className="inline-flex items-center gap-2">
                  <BedDouble className="h-4 w-4 text-primary" />
                  {t("{n} bed", { n: property.beds })}
                </span>
                <span className="inline-flex items-center gap-2">
                  <Bath className="h-4 w-4 text-primary" />
                  {t("{n} bath", { n: property.baths })}
                </span>
                {property.area > 0 && (
                  <span className="inline-flex items-center gap-2">
                    <Maximize2 className="h-4 w-4 text-primary" />
                    {property.area} m²
                  </span>
                )}
              </div>

              <Tabs defaultValue="overview" className="mt-10">
                <TabsList className="rounded-full">
                  <TabsTrigger value="overview" className="rounded-full">
                    {t("Overview")}
                  </TabsTrigger>
                  <TabsTrigger value="amenities" className="rounded-full">
                    {t("Amenities")}
                  </TabsTrigger>
                  <TabsTrigger value="location" className="rounded-full">
                    {t("Location")}
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="overview" className="mt-6">
                  <p className="text-lg leading-relaxed text-muted-foreground text-balance">
                    {property.description}
                  </p>
                </TabsContent>
                <TabsContent value="amenities" className="mt-6">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {property.amenities.map((a) => (
                      <div
                        key={a}
                        className="flex items-center gap-2 rounded-xl border border-border bg-card p-3 text-sm"
                      >
                        <Check className="h-4 w-4 text-primary" />
                        {a}
                      </div>
                    ))}
                  </div>
                </TabsContent>
                <TabsContent value="location" className="mt-6">
                  <PropertyMap address={property.location} title={property.title} />
                </TabsContent>
              </Tabs>
            </div>

            <section className="mt-10" aria-labelledby="available-units-heading">
              <h2
                id="available-units-heading"
                className="font-display text-2xl font-semibold tracking-tight"
              >
                {t("Units")}
              </h2>
              {unitSummaryError && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  {unitSummaryError}
                </p>
              )}
              {unitSummary && (
                <div className="mt-4 space-y-4 rounded-2xl border border-border bg-card p-4">
                  <div className="flex flex-wrap gap-2 text-sm">
                    <span className="rounded-full bg-muted px-3 py-1">
                      {t("{n} total units", { n: unitSummary.totalUnits })}
                    </span>
                    <span className="rounded-full bg-success/15 px-3 py-1 text-success">
                      {t("{n} vacant", { n: unitSummary.byStatus.available })}
                    </span>
                    {unitSummary.byStatus.occupied > 0 && (
                      <span className="rounded-full bg-muted px-3 py-1 text-muted-foreground">
                        {t("{n} occupied", { n: unitSummary.byStatus.occupied })}
                      </span>
                    )}
                    {unitSummary.byStatus.maintenance > 0 && (
                      <span className="rounded-full bg-warning/15 px-3 py-1 text-warning">
                        {t("{n} under maintenance", { n: unitSummary.byStatus.maintenance })}
                      </span>
                    )}
                  </div>
                  <ul
                    className="grid gap-2 sm:grid-cols-2"
                    aria-label={t("Unit availability by floor")}
                  >
                    {unitSummary.floors.map((floor) => (
                      <li
                        key={`${floor.block ?? "none"}-${floor.level}-${floor.label}`}
                        className="rounded-xl border border-border px-3 py-2 text-sm"
                      >
                        <span className="font-medium">
                          {floor.block ? `${blockLabel(floor.block)} · ` : ""}
                          <T>
                            {(floor.label === defaultFloorName(floor.level)
                              ? defaultFloorName(floor.level, null, t)
                              : t(floor.label)) ?? ""}
                          </T>
                        </span>
                        {floor.use && floor.use !== "residential" && (
                          <span className="ml-1.5 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                            {t(purposeLabel(floor.use))}
                          </span>
                        )}
                        <span className="text-muted-foreground">
                          {" "}
                          ·{" "}
                          {t("{available} of {total} vacant", {
                            available: floor.available,
                            total: floor.total,
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {(unitSummary.parking?.length ?? 0) > 0 && (
                    <p className="mt-2 text-sm text-muted-foreground">
                      {t("Parking")}:{" "}
                      {unitSummary.parking
                        ?.map((p) => {
                          const level =
                            p.label === defaultFloorName(p.level)
                              ? defaultFloorName(p.level, null, t)
                              : p.label;
                          return p.block ? `${blockLabel(p.block)} · ${level}` : level;
                        })
                        .join(", ")}
                    </p>
                  )}
                </div>
              )}
              {property.status !== "available" ? (
                <p className="mt-3 text-muted-foreground">
                  {t("This home is not accepting applications right now.")}
                </p>
              ) : (
                <details
                  ref={unitsRef}
                  className="mt-4"
                  onToggle={(event) => {
                    if (event.currentTarget.open) void loadUnitDetails();
                  }}
                >
                  <summary className="cursor-pointer text-sm font-medium text-primary">
                    {canApply ? t("View and request a specific unit") : t("View units")}
                  </summary>
                  {unitsLoading && (
                    <p className="mt-3 text-sm text-muted-foreground">{t("Loading units…")}</p>
                  )}
                  {unitsError && (
                    <p role="alert" className="mt-3 text-sm text-destructive">
                      {unitsError}
                    </p>
                  )}
                  {unitsLoaded && unitDetails.length === 0 && (
                    <p className="mt-3 text-muted-foreground">
                      {t(
                        "No units are listed right now. Submit a general request and the caretaker will suggest one.",
                      )}
                    </p>
                  )}
                  {unitsLoaded && unitDetails.length > 0 && (
                    <ul aria-label={t("Units")} className="mt-4 grid gap-3 sm:grid-cols-2">
                      {unitDetails.map((unit) => (
                        <li
                          key={unit._id}
                          className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-display text-lg font-semibold">
                                {unit.houseStyle
                                  ? unit.name
                                  : t("Unit {name}", { name: unit.name })}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {unit.blockName ? blockLabel(unit.blockName) : ""}
                                {!unit.houseStyle &&
                                  `${unit.blockName ? " · " : ""}${floorName(unit.floorLevel, unit.floorLabel, null, t)}`}
                              </div>
                              {unitKindLabel(unit, t) && (
                                <div className="mt-0.5 text-xs font-medium text-foreground/80">
                                  {unitKindLabel(unit, t)}
                                </div>
                              )}
                              {unitDetailLabels(unit, t).length > 0 && (
                                <div className="mt-0.5 text-xs text-muted-foreground">
                                  {unitDetailLabels(unit, t).join(" · ")}
                                </div>
                              )}
                              {(unit.photos?.length ?? 0) > 0 && (
                                <div className="mt-2 flex gap-1.5 overflow-x-auto">
                                  {(unit.photos ?? []).slice(0, 4).map((src) => (
                                    <div
                                      key={src}
                                      className="relative h-14 w-20 shrink-0 overflow-hidden rounded-md bg-muted"
                                    >
                                      <Image
                                        src={src}
                                        unoptimized={!isOptimizableImage(src)}
                                        alt=""
                                        fill
                                        sizes="80px"
                                        className="object-cover"
                                      />
                                    </div>
                                  ))}
                                </div>
                              )}
                              {unit.broker?.name && (
                                <div className="mt-0.5 text-[11px] text-muted-foreground">
                                  {t("Listed by {name}", { name: unit.broker.name })}
                                </div>
                              )}
                            </div>
                            <div className="flex items-start gap-2">
                              <Badge variant="outline" className="rounded-full">
                                {t(statusLabel(unit.status))}
                              </Badge>
                              <UnitFavoriteButton unitId={unit._id} />
                            </div>
                          </div>
                          <div className="text-sm font-medium">
                            {formatMoney(
                              unit.effectiveRent ?? unit.rent ?? property.price,
                              property.currency,
                            )}
                            <span className="text-xs font-normal text-muted-foreground">
                              {" "}
                              {t("/ month")}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <BedDouble className="h-3.5 w-3.5" /> {t("{n} bed", { n: unit.beds })}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Bath className="h-3.5 w-3.5" /> {t("{n} bath", { n: unit.baths })}
                            </span>
                            {unit.area > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Maximize2 className="h-3.5 w-3.5" /> {unit.area} m²
                              </span>
                            )}
                          </div>
                          {canApply && (
                            <Button
                              size="sm"
                              className="rounded-full"
                              disabled={alreadyPending || unit.status !== "available"}
                              aria-label={t("Request {name}", { name: unit.name })}
                              onClick={() => {
                                setSelectedUnit(unit);
                                setOpen(true);
                              }}
                            >
                              <Send className="mr-2 h-3.5 w-3.5" />
                              {unit.status === "available"
                                ? t("Request this unit")
                                : t("Not available")}
                            </Button>
                          )}
                          {canVisit && unit.status === "available" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="rounded-full"
                              aria-label={t("Schedule a visit to {name}", { name: unit.name })}
                              onClick={() => startVisit({ id: unit._id, name: unit.name })}
                            >
                              <CalendarClock className="mr-2 h-3.5 w-3.5" />
                              {t("Schedule a visit")}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              )}
            </section>
          </div>

          {/* Sticky sidebar */}
          <aside className="lg:col-span-4">
            <div className="sticky top-24 rounded-2xl border border-border bg-card p-6 shadow-elevated">
              <div className="flex items-baseline justify-between">
                <div>
                  <div className="text-xs uppercase tracking-widest text-muted-foreground">
                    {t("Monthly")}
                  </div>
                  <div className="font-display text-3xl font-semibold">
                    {formatMoney(property.price, property.currency)}
                  </div>
                  <PriceHint amount={property.price} currency={property.currency} />
                </div>
                <Badge
                  className={`${
                    property.status === "available"
                      ? "bg-success/15 text-success hover:bg-success/20"
                      : property.status === "occupied"
                        ? "bg-muted text-muted-foreground"
                        : "bg-warning/15 text-warning hover:bg-warning/20"
                  }`}
                >
                  {t(statusLabel(property.status))}
                </Badge>
              </div>

              {!canApply && (
                <div className="mt-6 space-y-3">
                  <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                    {livesHere
                      ? t("You live here.")
                      : relation === "owned" ||
                          (user?.role === "admin" && property.ownerId === user.id)
                        ? t("This is your property.")
                        : managePath
                          ? t("You manage this property.")
                          : t("Only member and tenant accounts can apply for a home.")}
                  </p>
                  {livesHere && (
                    <Button asChild className="w-full rounded-full" size="lg">
                      <Link href="/dashboard/tenant/home">{t("Go to my home")}</Link>
                    </Button>
                  )}
                  {managePath && (
                    <Button asChild className="w-full rounded-full" size="lg">
                      <Link href={managePath}>{t("Manage this property")}</Link>
                    </Button>
                  )}
                  {/* An owner who doesn't own this property can claim it (system admin reviews). */}
                  {user?.role === "admin" && property.ownerId !== user.id && !relation && (
                    <ClaimPropertyCard propertyId={property._id} />
                  )}
                </div>
              )}

              {canApply && (
                <Dialog
                  open={open}
                  onOpenChange={(o) => {
                    setOpen(o);
                  }}
                >
                  <DialogTrigger asChild>
                    <Button
                      className="mt-6 w-full rounded-full"
                      size="lg"
                      disabled={property.status !== "available" || alreadyPending}
                      onClick={() => setSelectedUnit(null)}
                    >
                      <Send className="mr-2 h-4 w-4" />
                      {property.status !== "available"
                        ? t("Not available")
                        : alreadyPending
                          ? t("Application pending")
                          : t("Apply for this home")}
                    </Button>
                  </DialogTrigger>
                  {canVisit && (
                    <Button
                      variant="outline"
                      className="mt-3 w-full rounded-full"
                      size="lg"
                      onClick={() => {
                        if (hasUnits && unitsRef.current) {
                          // Visits are to a unit: open the list to choose one.
                          unitsRef.current.open = true;
                          unitsRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
                          return;
                        }
                        startVisit(null);
                      }}
                    >
                      <CalendarClock className="mr-2 h-4 w-4" />
                      {t("Schedule a visit")}
                    </Button>
                  )}
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle className="font-display text-2xl">
                        {selectedUnit
                          ? t("Request {unit} · {title}", {
                              unit: selectedUnit.name,
                              title: property.title,
                            })
                          : t("Apply for {title}", { title: property.title })}
                      </DialogTitle>
                      <DialogDescription>
                        {t("Send a quick request. The caretaker will review within 24 hours.")}
                      </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleApply} className="space-y-4">
                      <div>
                        <Label htmlFor="name">{t("Full name")}</Label>
                        <Input
                          id="name"
                          required
                          maxLength={100}
                          placeholder={t("Your name")}
                          value={form.name}
                          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                        />
                        {errors.name && (
                          <p className="mt-1 text-xs text-destructive">{errors.name}</p>
                        )}
                      </div>
                      <div>
                        <Label htmlFor="email">{t("Email")}</Label>
                        <Input
                          id="email"
                          type="email"
                          required
                          maxLength={255}
                          placeholder={t("you@example.com")}
                          value={form.email}
                          onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                        />
                        {errors.email && (
                          <p className="mt-1 text-xs text-destructive">{errors.email}</p>
                        )}
                      </div>
                      <div>
                        <Label htmlFor="msg">{t("Message")}</Label>
                        <Textarea
                          id="msg"
                          maxLength={500}
                          placeholder={t("Move-in date, questions…")}
                          value={form.message}
                          onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                        />
                        {errors.message && (
                          <p className="mt-1 text-xs text-destructive">{errors.message}</p>
                        )}
                      </div>
                      <DialogFooter>
                        <Button type="submit" className="w-full rounded-full" disabled={submitting}>
                          {submitting ? t("Submitting…") : t("Submit request")}
                        </Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              )}

              <div className="mt-6 space-y-3 border-t border-border pt-6 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("Type")}</span>
                  <span className="font-medium capitalize">{property.type}</span>
                </div>
                {property.area > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t("Area")}</span>
                    <span className="font-medium">{property.area} m²</span>
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>

        <ScheduleVisitDialog
          open={visitUnit !== undefined}
          onOpenChange={(o) => {
            if (!o) setVisitUnit(undefined);
          }}
          propertyId={property._id}
          propertyTitle={property.title}
          unit={visitUnit ?? null}
        />

        <PropertyLightbox
          open={lightboxOpen}
          onOpenChange={setLightboxOpen}
          images={gallery}
          title={property.title}
          index={safeActive}
          onIndexChange={setActive}
        />
      </div>
    </MarketingShell>
  );
};

export default PropertyDetails;
