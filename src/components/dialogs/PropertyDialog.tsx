"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { T } from "@/components/i18n/T";
import { CheckFindings } from "@/components/listing-check/CheckFindings";
import { CurrencyScope } from "@/components/money/currency-scope";
import { AmenityPicker } from "@/components/property/AmenityPicker";
import { LayoutRentsEditor } from "@/components/property/LayoutRentsEditor";
import { OneHouseSetup } from "@/components/property/OneHouseSetup";
import { PropertyCurrencyDialog } from "@/components/property/PropertyCurrencyDialog";
import { PropertyImageManager } from "@/components/property/PropertyImageManager";
import {
  PropertyStructureEditor,
  validateBlocks,
} from "@/components/property/PropertyStructureEditor";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useCaretakers } from "@/hooks/use-caretakers";
import { useCustodians } from "@/hooks/use-custodians";
import { useOpenedOnce } from "@/hooks/use-opened-once";
import {
  type BlockInputPayload,
  type LayoutRent,
  type Property,
  type PropertyInput,
  usePropertyMutations,
} from "@/hooks/use-properties";
import { usePropertyTypes } from "@/hooks/use-property-types";
import { HOUSE_STYLE_STOREYS } from "@/lib/building";
import {
  billingCurrenciesFor,
  CURRENCY_INFO,
  type CurrencyCode,
  countryCurrency,
  currencyOf,
  inCurrency,
} from "@/lib/currency";
import { PURPOSE_LABELS, UNIT_PURPOSES, type UnitPurpose } from "@/lib/domain-enums";
import { HOME_COUNTRIES, HOME_COUNTRY_CODES, homeCountryCode } from "@/lib/home-countries";
import { useT } from "@/lib/i18n/client";
import { mergeImageUrls } from "@/lib/images";
import {
  furnishEveryHome,
  isOneHouse,
  mainHouseBlock,
  mainHouseSummary,
  presetBlock,
  typePreset,
} from "@/lib/property-type-presets";
import {
  groupPropertyTypes,
  PROPERTY_SETUP_LABELS,
  propertyTypeLabel,
  propertyTypeSetup,
} from "@/lib/property-types";
import { isUserFacingError } from "@/lib/public-error";
import { statusLabel } from "@/lib/status-labels";
import { useUploadThing } from "@/lib/uploadthing";
import { cn } from "@/lib/utils";

const formSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  type: z.string().trim().min(1, "Type is required"),
  location: z.string().trim().min(1, "Location is required"),
  country: z.enum(HOME_COUNTRY_CODES),
  price: z.number().positive("Price must be greater than 0"),
  description: z.string(),
  images: z.string(),
  amenities: z.array(z.string()),
  beds: z.number().int().min(0, "Beds cannot be negative"),
  baths: z.number().int().min(0, "Baths cannot be negative"),
  area: z.number().min(0, "Area cannot be negative"),
  status: z.enum(["available", "occupied", "maintenance"]),
  purpose: z.enum(UNIT_PURPOSES),
  dateCompleted: z.string().optional(),
  caretakerIds: z.array(z.string()),
  custodianIds: z.array(z.string()),
  targetOwnerId: z.string(),
  published: z.boolean(),
});

type FormValues = z.infer<typeof formSchema>;

interface PropertyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  property?: Property | null;
  allowCaretakerIds?: boolean;
  systemAdmin?: boolean;
  /**
   * An agent on several owners' teams (decision 2026-12-10) chooses whose
   * property they are adding; only owners who let them add properties.
   */
  ownerChoices?: { id: string; name: string }[];
  onSuccess?: () => void;
}

const splitLines = (value: string): string[] =>
  value
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

export const PropertyDialog = ({
  open,
  onOpenChange,
  mode,
  property = null,
  allowCaretakerIds = true,
  systemAdmin = false,
  ownerChoices,
  onSuccess,
}: PropertyDialogProps) => {
  const t = useT();
  const { user } = useAuth();
  const { createProperty, updateProperty, pending } = usePropertyMutations();
  const { types } = usePropertyTypes();
  const [blocks, setBlocks] = useState<BlockInputPayload[]>([]);
  // Property types open their own tools (client decision 2026-12-12): the
  // one-house setup for a house, else the full editor. `autoBlocks` are the
  // blocks a type made and the owner has not changed, so another type may
  // replace them; anything the owner built is kept.
  const [structureMode, setStructureMode] = useState<"house" | "editor">("editor");
  const [autoBlocks, setAutoBlocks] = useState<BlockInputPayload[] | null>(null);
  const [furnished, setFurnished] = useState(false);
  const [layoutRents, setLayoutRents] = useState<LayoutRent[]>(property?.layoutRents ?? []);
  const [structureError, setStructureError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { startUpload, isUploading } = useUploadThing("propertyImages", {
    onUploadProgress: (p) => setUploadProgress(p),
    onClientUploadComplete: (res) => {
      const urls = res.map((file) => file.ufsUrl);
      setValue("images", mergeImageUrls(getValues("images"), urls));
      setUploadProgress(0);
      toast.success(t("Images uploaded"), {
        description:
          urls.length === 1
            ? t("1 image added.")
            : t("{count} images added.", { count: urls.length }),
      });
    },
    onUploadError: (error) => {
      setUploadProgress(0);
      toast.error(t("Image upload failed"), {
        description: isUserFacingError(error) ? error.message : undefined,
      });
    },
  });

  const buildDefaults = useCallback(
    (): FormValues => ({
      title: property?.title ?? "",
      type: property?.type ?? "apartment",
      location: property?.location ?? "",
      country: homeCountryCode(property?.country),
      price: property?.price ?? 0,
      description: property?.description ?? "",
      images: (property?.images ?? []).join("\n"),
      amenities: property?.amenities ?? [],
      beds: property?.beds ?? 0,
      baths: property?.baths ?? 0,
      area: property?.area ?? 0,
      status: property?.status ?? "available",
      // Parking is a floor use; a property saved as parking opens as homes.
      purpose:
        property?.purpose && property.purpose !== "parking" ? property.purpose : "residential",
      dateCompleted: property?.dateCompleted ? property.dateCompleted.slice(0, 10) : "",
      caretakerIds: property?.caretakerIds ?? [],
      custodianIds: property?.custodianIds ?? [],
      targetOwnerId: "",
      // Under review counts as "on": the owner asked to publish and a person is checking it.
      published: Boolean(property?.published || property?.listingCheck?.status === "under_review"),
    }),
    [property],
  );

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    clearErrors,
    getValues,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: buildDefaults(),
  });

  const targetOwnerId = watch("targetOwnerId");
  const chooseOwner = !systemAdmin && mode === "create" && (ownerChoices?.length ?? 0) > 1;
  // A property manager editing an owner's property also sees that owner's team.
  const managedOwnerId =
    !systemAdmin && mode === "edit" && property?.ownerId && user?.role === "admin"
      ? property.ownerId !== user.id
        ? property.ownerId
        : undefined
      : undefined;
  const assignmentOwnerId =
    systemAdmin && mode === "edit"
      ? property?.ownerId
      : systemAdmin
        ? targetOwnerId
        : managedOwnerId;
  const canLoadAssignmentLists = allowCaretakerIds && (!systemAdmin || Boolean(assignmentOwnerId));
  const { caretakers } = useCaretakers(assignmentOwnerId, canLoadAssignmentLists, true);
  const { custodians } = useCustodians(assignmentOwnerId, true, canLoadAssignmentLists);

  const statuses: Property["status"][] = ["available", "occupied", "maintenance"];

  // Keep the current property's type selectable even if it has been
  // deactivated, so editing never silently drops the value.
  const typeOptions = useMemo(() => {
    const options = types.map((t) => ({
      key: t.key,
      label: t.label,
      order: t.order,
      setup: propertyTypeSetup(t.key, t.setup),
    }));
    const current = property?.type;
    if (current && !options.some((o) => o.key === current)) {
      options.push({
        key: current,
        label: propertyTypeLabel(current),
        order: 0,
        setup: propertyTypeSetup(current),
      });
    }
    return options;
  }, [types, property?.type]);

  const selectedCaretakerIds = watch("caretakerIds");
  const selectedCustodianIds = watch("custodianIds");
  const selectedStatus = watch("status");
  const selectedType = watch("type");
  const typeGroups = useMemo(() => groupPropertyTypes(typeOptions), [typeOptions]);
  const presetOf = useCallback(
    (key: string) =>
      typePreset(
        key,
        typeOptions.find((option) => option.key === key)?.setup ?? propertyTypeSetup(key),
      ),
    [typeOptions],
  );
  const preset = useMemo(() => presetOf(selectedType), [presetOf, selectedType]);
  const newBlock = useCallback((index: number) => presetBlock(preset, index), [preset]);

  /** Choosing a type fills in its preset on a new property (the owner can change all of it). */
  const chooseType = (key: string) => {
    setValue("type", key as FormValues["type"]);
    if (mode !== "create") return;
    const next = presetOf(key);
    setValue("purpose", next.purpose);
    setFurnished(Boolean(next.furnished));
    const untouched = blocks.length === 0 || blocks === autoBlocks;
    if (next.setup === "house") {
      const style = next.houseStyle ?? "bungalow";
      if (untouched) {
        const made = [mainHouseBlock(style)];
        setBlocks(made);
        setAutoBlocks(made);
        setStructureMode("house");
        syncHouseFields(made[0]);
      } else if (isOneHouse(blocks)) {
        const [block] = blocks;
        const made = [
          {
            ...block,
            floors: [
              { ...block.floors[0], houseStyle: style, houseStoreys: HOUSE_STYLE_STOREYS[style] },
            ],
          },
        ];
        setBlocks(made);
        if (blocks === autoBlocks) setAutoBlocks(made);
      }
      return;
    }
    if (untouched) {
      const made = next.setup === "estate" ? [presetBlock(next, 0)] : [];
      setBlocks(made);
      setAutoBlocks(made.length > 0 ? made : null);
    }
    setStructureMode("editor");
  };

  /** The one house's bedrooms, bathrooms and size fill the property's own fields. */
  const syncHouseFields = (block: BlockInputPayload) => {
    const summary = mainHouseSummary(block);
    if (!summary) return;
    setValue("beds", summary.beds);
    setValue("baths", summary.baths);
    if (summary.area > 0) setValue("area", summary.area);
  };
  const selectedPublished = watch("published");

  // The currency it bills in (client decision 2026-12-11): chosen on create
  // (the country's or USD), switched later at a confirmed rate.
  const initialCurrency = useCallback(
    (): CurrencyCode =>
      property ? currencyOf(property.currency) : countryCurrency(homeCountryCode(undefined)),
    [property],
  );
  const [currency, setCurrency] = useState<CurrencyCode>(initialCurrency);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const currencyMounted = useOpenedOnce(currencyOpen);
  const canSwitchCurrency =
    mode === "edit" && Boolean(property?._id) && (systemAdmin || user?.role === "admin");

  useEffect(() => {
    if (open) {
      reset(buildDefaults());
      setBlocks([]);
      setAutoBlocks(null);
      setStructureMode("editor");
      setFurnished(false);
      setLayoutRents(property?.layoutRents ?? []);
      setStructureError(null);
      setCurrency(initialCurrency());
    }
  }, [open, buildDefaults, reset, initialCurrency]);

  const pickCountry = (code: string) => {
    const country = homeCountryCode(code);
    setValue("country", country, { shouldDirty: true });
    // A new property keeps a currency the new country allows, else takes its own.
    if (mode === "create" && !billingCurrenciesFor(country).includes(currency)) {
      setCurrency(countryCurrency(country));
    }
  };

  const currencySwitched = async (next: CurrencyCode) => {
    setCurrency(next);
    // Prices were converted on the server: take the new price so saving
    // this form doesn't write the old one back.
    if (!property?._id) return;
    const res = await fetch(`/api/v1/properties/${property._id}`, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    const price = json?.data?.price;
    if (typeof price === "number") setValue("price", price);
  };

  const toggleCaretaker = (id: string) => {
    const next = selectedCaretakerIds.includes(id)
      ? selectedCaretakerIds.filter((x) => x !== id)
      : [...selectedCaretakerIds, id];
    setValue("caretakerIds", next);
  };

  const toggleCustodian = (id: string) => {
    const next = selectedCustodianIds.includes(id)
      ? selectedCustodianIds.filter((x) => x !== id)
      : [...selectedCustodianIds, id];
    setValue("custodianIds", next);
  };

  const caretakerOptions = [
    ...caretakers.map((c) => ({ id: c.id, label: c.name || c.email || c.id })),
    ...(property?.caretakerIds ?? [])
      .filter((id) => !caretakers.some((c) => c.id === id))
      .map((id) => ({ id, label: id })),
  ];
  const custodianOptions = [
    ...custodians.map((c) => ({ id: c.id, label: c.name || c.email || c.id })),
    ...(property?.custodianIds ?? [])
      .filter((id) => !custodians.some((c) => c.id === id))
      .map((id) => ({ id, label: id })),
  ];

  const onSubmit = async (values: FormValues) => {
    if (systemAdmin && mode === "create" && !values.targetOwnerId.trim()) {
      setError("targetOwnerId", { message: "Property owner id is required" });
      return;
    }
    if (chooseOwner && !values.targetOwnerId) {
      setError("targetOwnerId", { message: t("Choose the owner this property belongs to.") });
      return;
    }

    const structureIssues =
      mode === "create" && blocks.length > 0 ? validateBlocks(blocks, values.purpose) : [];
    if (structureIssues.length > 0) {
      setStructureError(structureIssues[0]);
      return;
    }
    setStructureError(null);

    const payload: PropertyInput = {
      title: values.title,
      type: values.type,
      location: values.location,
      country: values.country,
      price: values.price,
      // Sent when set, and always on edit so they can be cleared.
      ...(layoutRents.length > 0 || mode === "edit" ? { layoutRents } : {}),
      ...(mode === "create" ? { currency } : {}),
      // Editing: an emptied description is saved as empty (so an owner can remove text).
      description: values.description.trim() || (mode === "edit" ? "" : undefined),
      images: splitLines(values.images),
      amenities: values.amenities,
      beds: values.beds,
      baths: values.baths,
      purpose: values.purpose,
      dateCompleted: values.dateCompleted ? values.dateCompleted : null,
    };
    if (values.area > 0) payload.area = values.area;
    payload.published = values.published;
    if (allowCaretakerIds) {
      payload.caretakerIds = values.caretakerIds;
      payload.custodianIds = values.custodianIds;
    }
    if (mode === "edit") payload.status = values.status;
    if (systemAdmin && mode === "create") payload.targetOwnerId = values.targetOwnerId.trim();
    if (!systemAdmin && mode === "create" && ownerChoices && ownerChoices.length > 0) {
      // One owner to choose from: theirs without asking.
      payload.targetOwnerId = chooseOwner ? values.targetOwnerId : (ownerChoices[0]?.id ?? "");
    }
    if (mode === "create" && blocks.length > 0) {
      payload.blocks =
        furnished && preset.furnished ? furnishEveryHome(blocks, values.purpose) : blocks;
    }

    try {
      if (mode === "create") {
        await createProperty(payload);
        toast.success(t("Property created"), {
          description: t("{title} was added to your portfolio.", { title: payload.title }),
        });
      } else if (property) {
        const saved = await updateProperty(property._id, payload);
        if (saved?.verificationRequired) {
          toast.info(t("Saved, not published yet"), {
            description: t(
              "Verify your account before anything goes public. Send your documents in Settings, Identity & verification.",
            ),
          });
        } else if (saved && values.published && !saved.published) {
          toast.info(t("Saved. Under review"), {
            description: t(
              "A person at Custodian Homes is checking it before it shows on Find a Home. We will let you know.",
            ),
          });
        } else if (values.published && !property.published) {
          toast.success(t("Saved and on Find a Home"));
        } else {
          toast.success(t("Property updated"), {
            description: t("{title} was saved.", { title: payload.title }),
          });
        }
      }
      onSuccess?.();
      onOpenChange(false);
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(
        mode === "create" ? t("Could not create property") : t("Could not update property"),
        {
          description: message,
        },
      );
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <T>{mode === "create" ? "Add property" : "Edit property"}</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              {mode === "create"
                ? "List a new property in your portfolio."
                : "Update the details of this property."}
            </T>
          </DialogDescription>
        </DialogHeader>

        <CurrencyScope currency={currency}>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="property-title">
                <T>{"Title"}</T>
              </Label>
              <Input
                id="property-title"
                placeholder={t("e.g. Sunlit Studio in Kilimani")}
                {...register("title")}
                maxLength={150}
              />
              {errors.title && <p className="text-xs text-destructive">{errors.title.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>
                  <T>{"Type"}</T>
                </Label>
                <Select value={selectedType} onValueChange={chooseType}>
                  <SelectTrigger aria-label={t("Type")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {typeGroups.map((group) => (
                      <SelectGroup key={group.setup}>
                        <SelectLabel>
                          <T>{PROPERTY_SETUP_LABELS[group.setup]}</T>
                        </SelectLabel>
                        {group.types.map((option) => (
                          <SelectItem key={option.key} value={option.key}>
                            <T>{option.label ?? ""}</T>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="property-price">
                  {inCurrency(t("Price (KES/month)"), currency)}
                </Label>
                <Input
                  id="property-price"
                  type="number"
                  min={0}
                  placeholder="45000"
                  {...register("price", { valueAsNumber: true })}
                />
                {errors.price && <p className="text-xs text-destructive">{errors.price.message}</p>}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
              <div className="space-y-2">
                <Label htmlFor="property-location">
                  <T>{"Location"}</T>
                </Label>
                <Input
                  id="property-location"
                  placeholder={t("e.g. Kilimani, Nairobi")}
                  {...register("location")}
                />
                {errors.location && (
                  <p className="text-xs text-destructive">{t(errors.location.message ?? "")}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="property-country">
                  <T>{"Country"}</T>
                </Label>
                <Select value={watch("country")} onValueChange={pickCountry}>
                  <SelectTrigger id="property-country">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {HOME_COUNTRIES.map((country) => (
                      <SelectItem key={country.code} value={country.code}>
                        {t(country.name)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="property-currency">{t("Billing currency")}</Label>
              {mode === "create" ? (
                <Select value={currency} onValueChange={(v) => setCurrency(currencyOf(v))}>
                  <SelectTrigger id="property-currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {billingCurrenciesFor(watch("country")).map((code) => (
                      <SelectItem key={code} value={code}>
                        {code} · {t(CURRENCY_INFO[code].name)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <span id="property-currency" className="text-sm">
                    {currency} · {t(CURRENCY_INFO[currency].name)}
                  </span>
                  {canSwitchCurrency && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-full"
                      disabled={pending}
                      onClick={() => setCurrencyOpen(true)}
                    >
                      {t("Change")}
                    </Button>
                  )}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {t("Rents, invoices and payments for this property are in this currency.")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="property-purpose">
                  <T>{"Property Purpose"}</T>
                </Label>
                <Select
                  value={watch("purpose")}
                  onValueChange={(val) => setValue("purpose", val as UnitPurpose)}
                >
                  <SelectTrigger id="property-purpose" aria-label={t("Property Purpose")}>
                    <SelectValue placeholder={t("Select purpose")} />
                  </SelectTrigger>
                  <SelectContent>
                    {UNIT_PURPOSES.map((p) => (
                      <SelectItem key={p} value={p}>
                        <T>{PURPOSE_LABELS[p] ?? ""}</T>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="property-date-completed">
                  <T>{"Date Completed"}</T>
                </Label>
                <Input id="property-date-completed" type="date" {...register("dateCompleted")} />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="property-description">
                <T>{"Description"}</T>
              </Label>
              <Textarea
                id="property-description"
                rows={3}
                placeholder={t("A short description of the property…")}
                {...register("description")}
                maxLength={5000}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="property-images">
                  <T>{"Images"}</T>
                </Label>
                <span className="text-xs text-muted-foreground">
                  {splitLines(watch("images")).length} <T>{"selected"}</T>
                </span>
              </div>
              <PropertyImageManager
                value={watch("images")}
                onChange={(next) => setValue("images", next, { shouldDirty: true })}
                disabled={pending}
              />
              <details className="rounded-lg border border-border bg-muted/20 px-3 py-2">
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                  <T>{"Add image URLs manually"}</T>
                </summary>
                <Textarea
                  id="property-images"
                  rows={2}
                  className="mt-2"
                  placeholder={t("One image URL per line")}
                  {...register("images")}
                />
              </details>
              <div className="space-y-2 pt-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    const files = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = "";
                    if (files.length === 0) return;
                    setUploadProgress(0);
                    await startUpload(files);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isUploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {isUploading
                    ? t("Uploading… {percent}%", { percent: uploadProgress })
                    : t("Upload images")}
                </Button>
                {isUploading && (
                  <div className="h-1.5 w-full rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label>
                <T>{"Amenities"}</T>
              </Label>
              <AmenityPicker
                value={watch("amenities")}
                onChange={(next) => setValue("amenities", next)}
                disabled={pending}
              />
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="property-beds">
                  <T>{"Beds"}</T>
                </Label>
                <Input
                  id="property-beds"
                  type="number"
                  min={0}
                  {...register("beds", { valueAsNumber: true })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="property-baths">
                  <T>{"Baths"}</T>
                </Label>
                <Input
                  id="property-baths"
                  type="number"
                  min={0}
                  {...register("baths", { valueAsNumber: true })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="property-area">
                  <T>{"Area (m²)"}</T>
                </Label>
                <Input
                  id="property-area"
                  type="number"
                  min={0}
                  {...register("area", { valueAsNumber: true })}
                />
              </div>
            </div>

            <LayoutRentsEditor
              rows={layoutRents}
              onChange={setLayoutRents}
              currency={currency}
              disabled={pending}
            />

            {mode === "create" && (
              <>
                {preset.furnished ? (
                  <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
                    <div className="space-y-0.5">
                      <Label htmlFor="property-furnished">
                        <T>{"Every home furnished"}</T>
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        <T>
                          {
                            "Serviced apartments: each home is saved with Furnished ticked. Untick a home here or later in Units."
                          }
                        </T>
                      </p>
                    </div>
                    <Switch
                      id="property-furnished"
                      checked={furnished}
                      onCheckedChange={setFurnished}
                      disabled={pending}
                    />
                  </div>
                ) : null}
                {structureMode === "house" && isOneHouse(blocks) ? (
                  <OneHouseSetup
                    block={blocks[0]}
                    disabled={pending}
                    onChange={(block) => {
                      setBlocks([block]);
                      syncHouseFields(block);
                    }}
                    onUseEditor={() => setStructureMode("editor")}
                    onRemove={() => {
                      setBlocks([]);
                      setAutoBlocks(null);
                      setStructureMode("editor");
                    }}
                  />
                ) : (
                  <PropertyStructureEditor
                    blocks={blocks}
                    onChange={setBlocks}
                    baseRent={watch("price")}
                    propertyPurpose={watch("purpose")}
                    disabled={pending}
                    newBlock={newBlock}
                    typePreset={preset}
                  />
                )}
                {structureError && <p className="text-xs text-destructive">{structureError}</p>}
              </>
            )}

            {mode === "edit" ? (
              <div className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <Label htmlFor="property-published">
                      <T>{"Published on Find a Home"}</T>
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        {
                          "An automatic check runs when you publish or change the name, location, description or photos. If all is well it shows at once; otherwise a person at Custodian Homes checks it first."
                        }
                      </T>
                    </p>
                  </div>
                  <Switch
                    id="property-published"
                    checked={selectedPublished}
                    onCheckedChange={(v) => setValue("published", v)}
                  />
                </div>
                {property?.listingCheck?.status === "under_review" ? (
                  <CheckFindings reasons={property.listingCheck.reasons ?? []} />
                ) : null}
                {property?.listingCheck?.status === "rejected" && property.listingCheck.note ? (
                  <p className="break-words rounded-lg bg-destructive/10 p-2 text-xs text-destructive">
                    {t("Not published: {reason}", { reason: property.listingCheck.note })}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="rounded-lg border border-border p-3 text-xs text-muted-foreground">
                <T>
                  {
                    "New properties start unpublished. Once it is added, open Edit and turn on Published to show it on Find a Home."
                  }
                </T>
              </p>
            )}

            {mode === "edit" && (
              <div className="space-y-2">
                <Label>
                  <T>{"Status"}</T>
                </Label>
                <Select
                  value={selectedStatus}
                  onValueChange={(v) => setValue("status", v as Property["status"])}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statuses.map((s) => (
                      <SelectItem key={s} value={s} className="">
                        <T>{statusLabel(s) ?? ""}</T>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {chooseOwner && (
              <div className="space-y-2">
                <Label htmlFor="property-owner-choice">
                  <T>{"Owner"}</T>
                </Label>
                <Select
                  value={targetOwnerId}
                  onValueChange={(value) => {
                    setValue("targetOwnerId", value);
                    clearErrors("targetOwnerId");
                  }}
                >
                  <SelectTrigger id="property-owner-choice">
                    <SelectValue placeholder={t("Choose the owner")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(ownerChoices ?? []).map((owner) => (
                      <SelectItem key={owner.id} value={owner.id}>
                        {owner.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.targetOwnerId && (
                  <p className="text-xs text-destructive">{errors.targetOwnerId.message}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  <T>{"The property is added to this owner's portfolio."}</T>
                </p>
              </div>
            )}

            {systemAdmin && mode === "create" && (
              <div className="space-y-2">
                <Label htmlFor="property-owner">
                  <T>{"Property owner id"}</T>
                </Label>
                <Input
                  id="property-owner"
                  placeholder={t("24-hex owner user id")}
                  {...register("targetOwnerId")}
                />
                {errors.targetOwnerId && (
                  <p className="text-xs text-destructive">{errors.targetOwnerId.message}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  <T>{"The property is created on behalf of this owner."}</T>
                </p>
              </div>
            )}

            {allowCaretakerIds && caretakerOptions.length > 0 && (
              <div className="space-y-2">
                <Label>
                  <T>{"Assigned caretakers"}</T>
                </Label>
                <div className="flex flex-wrap gap-2">
                  {caretakerOptions.map((c) => {
                    const selected = selectedCaretakerIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleCaretaker(c.id)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:border-primary/50",
                        )}
                      >
                        <T>{c.label ?? ""}</T>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {allowCaretakerIds && custodianOptions.length > 0 && (
              <div className="space-y-2">
                <Label>
                  <T>{"Assigned custodians"}</T>
                </Label>
                <div className="flex flex-wrap gap-2">
                  {custodianOptions.map((c) => {
                    const selected = selectedCustodianIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleCustodian(c.id)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:border-primary/50",
                        )}
                      >
                        <T>{c.label ?? ""}</T>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                disabled={pending}
                onClick={() => onOpenChange(false)}
              >
                <T>{"Cancel"}</T>
              </Button>
              <Button type="submit" className="rounded-full" disabled={pending}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                <T>{mode === "create" ? "Create property" : "Save changes"}</T>
              </Button>
            </DialogFooter>
          </form>
        </CurrencyScope>
        {currencyMounted && property?._id && (
          <PropertyCurrencyDialog
            propertyId={property._id}
            open={currencyOpen}
            onOpenChange={setCurrencyOpen}
            onChanged={(next) => void currencySwitched(next)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};
