"use client";

import { Loader2, Upload, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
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
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useProperties } from "@/hooks/use-properties";
import { useUnits } from "@/hooks/use-units";
import { billingCurrenciesFor, type CurrencyCode, inCurrency } from "@/lib/currency";
import { floorName } from "@/lib/floor-names";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import type { OwnerSaleListing } from "@/lib/sales";
import { useUploadThing } from "@/lib/uploadthing";
import { saleFetch } from "./sale-ui";

const MIN_PHOTOS = 3;
const MAX_PHOTOS = 20;

interface Form {
  propertyId: string;
  scope: "property" | "unit";
  unitId: string;
  title: string;
  description: string;
  propertyType: string;
  county: string;
  area: string;
  price: string;
  /** "" = the home's country's own currency. */
  currency: CurrencyCode | "";
  bedrooms: string;
  bathrooms: string;
  sizeSqm: string;
  photos: { url: string; key: string }[];
}

const EMPTY: Form = {
  propertyId: "",
  scope: "property",
  unitId: "",
  title: "",
  description: "",
  propertyType: "",
  county: "",
  area: "",
  price: "",
  currency: "",
  bedrooms: "0",
  bathrooms: "0",
  sizeSqm: "0",
  photos: [],
};

function fromListing(l: OwnerSaleListing): Form {
  return {
    propertyId: l.propertyId,
    scope: l.unitId ? "unit" : "property",
    unitId: l.unitId,
    title: l.title,
    description: l.description,
    propertyType: l.propertyType,
    county: l.county,
    area: l.area,
    price: String(l.price),
    currency: l.currency,
    bedrooms: String(l.bedrooms),
    bathrooms: String(l.bathrooms),
    sizeSqm: String(l.sizeSqm),
    photos: l.photos,
  };
}

interface Props {
  open: boolean;
  /** Edit this listing; create a new one when missing. */
  editing?: OwnerSaleListing | null;
  onClose: () => void;
  onSaved: () => void;
}

/**
 * List a property (whole) or one unit for sale, or edit a listing. Details and
 * photos are filled in from the property / unit and can be changed. Editing a
 * live listing sends it back for review.
 */
export function SaleListingDialog({ open, editing, onClose, onSaved }: Props) {
  const t = useT();
  const { user } = useAuth();
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const creating = !editing;
  const { properties, loading: loadingProperties } = useProperties(
    user?.id ? { ownerId: user.id } : undefined,
  );
  const { units, loading: loadingUnits } = useUnits(
    { propertyId: form.propertyId || undefined },
    {
      enabled: creating && open && form.scope === "unit" && Boolean(form.propertyId),
      fetchAll: true,
    },
  );

  useEffect(() => {
    if (open) setForm(editing ? fromListing(editing) : EMPTY);
  }, [open, editing]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const property = useMemo(
    () => properties.find((p) => p._id === form.propertyId),
    [properties, form.propertyId],
  );

  // Priced in the home's country's currency or USD (client decision 2026-12-11).
  const home = properties.find((p) => p._id === (editing?.propertyId || form.propertyId));
  const currencies = billingCurrenciesFor(home?.country ?? "KE");
  const shownCurrency = form.currency || currencies[0];

  // Fill in from the chosen home (creating only).
  const prefillProperty = (id: string) => {
    const p = properties.find((x) => x._id === id);
    if (!p) return set("propertyId", id);
    setForm((f) => ({
      ...f,
      propertyId: id,
      currency: "",
      unitId: "",
      title: f.scope === "property" ? p.title : f.title,
      description: p.description ?? "",
      propertyType: p.type ?? "",
      area: p.location ?? "",
      bedrooms: String(p.beds ?? 0),
      bathrooms: String(p.baths ?? 0),
      sizeSqm: String(p.area ?? 0),
      photos: (p.images ?? []).slice(0, MAX_PHOTOS).map((url) => ({ url, key: "" })),
    }));
  };
  const prefillUnit = (id: string) => {
    const u = units.find((x) => x._id === id);
    setForm((f) => ({
      ...f,
      unitId: id,
      title: u && property ? `${u.name} · ${property.title}` : f.title,
      bedrooms: String(u?.beds ?? f.bedrooms),
      bathrooms: String(u?.baths ?? f.bathrooms),
      sizeSqm: String(u?.area ?? f.sizeSqm),
    }));
  };

  const { startUpload, isUploading } = useUploadThing("propertyImages", {
    onUploadError: (e) => {
      toast.error(isUserFacingError(e) ? e.message : t("Upload failed"));
    },
  });
  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_PHOTOS - form.photos.length;
    const res = await startUpload(Array.from(files).slice(0, room));
    if (res) {
      set("photos", [
        ...form.photos,
        ...res.map((r) => ({ url: r.ufsUrl, key: (r as { key?: string }).key ?? "" })),
      ]);
    }
  };

  const price = Number(form.price);
  const missing = [
    creating && !form.propertyId ? t("Choose the property") : "",
    creating && form.scope === "unit" && !form.unitId ? t("Choose the unit") : "",
    form.title.trim().length < 3 ? t("Add a title") : "",
    !(price >= 1) ? t("Enter the asking price") : "",
    form.county.trim().length < 2 ? t("Enter the county") : "",
    form.area.trim().length < 2 ? t("Enter the area / estate") : "",
  ].filter(Boolean);
  const live = editing && ["submitted", "approved", "expired"].includes(editing.status);

  const save = async () => {
    if (missing.length > 0) return;
    setSaving(true);
    const body = {
      title: form.title.trim(),
      description: form.description.trim(),
      propertyType: form.propertyType.trim(),
      county: form.county.trim(),
      area: form.area.trim(),
      price: Math.round(price),
      ...(form.currency ? { currency: form.currency } : {}),
      bedrooms: Number(form.bedrooms) || 0,
      bathrooms: Number(form.bathrooms) || 0,
      sizeSqm: Number(form.sizeSqm) || 0,
      photos: form.photos,
    };
    try {
      if (editing) {
        await saleFetch(`/api/v1/sale-listings/${editing._id}`, { method: "PATCH", body });
        toast.success(
          live
            ? t("Saved. Send it for review again to put it back on the Marketplace.")
            : t("Changes saved"),
        );
      } else {
        await saleFetch("/api/v1/sale-listings", {
          method: "POST",
          body: {
            ...body,
            propertyId: form.propertyId,
            unitId: form.scope === "unit" ? form.unitId : "",
          },
        });
        toast.success(t("Draft saved. Send it for review when it's ready."));
      }
      onSaved();
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not save"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <T>{editing ? "Edit home for sale" : "List a home for sale"}</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              {
                "An automatic check looks at every listing before it goes on the Marketplace. Your tenants, leases and rent are not affected."
              }
            </T>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {creating ? (
            <div className="space-y-4 rounded-xl border border-border p-4">
              <div className="space-y-2">
                <Label htmlFor="sale-property">
                  <T>{"Property"}</T>
                </Label>
                <Select value={form.propertyId} onValueChange={prefillProperty}>
                  <SelectTrigger id="sale-property">
                    <SelectValue
                      placeholder={loadingProperties ? t("Loading…") : t("Choose the property")}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {properties.map((p) => (
                      <SelectItem key={p._id} value={p._id}>
                        {p.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!loadingProperties && properties.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    <T>{"Add a property first. Only properties you own can be sold here."}</T>
                  </p>
                ) : null}
              </div>
              <fieldset className="grid gap-2 sm:grid-cols-2">
                <legend className="sr-only">
                  <T>{"What are you selling?"}</T>
                </legend>
                {(
                  [
                    ["property", "The whole property", "The building or house with all its units"],
                    ["unit", "One unit", "For example one apartment in the building"],
                  ] as const
                ).map(([scope, label, hint]) => (
                  <button
                    key={scope}
                    type="button"
                    aria-pressed={form.scope === scope}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        scope,
                        unitId: "",
                        title: scope === "property" && property ? property.title : f.title,
                      }))
                    }
                    className={`rounded-lg border p-3 text-left text-sm ${form.scope === scope ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"}`}
                  >
                    <span className="block font-medium">
                      <T>{label}</T>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      <T>{hint}</T>
                    </span>
                  </button>
                ))}
              </fieldset>
              {form.scope === "unit" ? (
                <div className="space-y-2">
                  <Label htmlFor="sale-unit">
                    <T>{"Unit"}</T>
                  </Label>
                  <Select
                    value={form.unitId}
                    onValueChange={prefillUnit}
                    disabled={!form.propertyId}
                  >
                    <SelectTrigger id="sale-unit">
                      <SelectValue
                        placeholder={
                          form.propertyId && loadingUnits ? t("Loading…") : t("Choose the unit")
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {units.map((u) => (
                        <SelectItem key={u._id} value={u._id}>
                          {u.name} · {floorName(u.floorLevel, u.floorLabel, null, t)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="sale-title">
              <T>{"Title"}</T>
            </Label>
            <Input
              id="sale-title"
              maxLength={160}
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="sale-price">
                {inCurrency(t("Asking price (KES)"), shownCurrency)}
              </Label>
              <div className="flex gap-2">
                <Input
                  id="sale-price"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={form.price}
                  onChange={(e) => set("price", e.target.value)}
                />
                <Select
                  value={shownCurrency}
                  onValueChange={(v) => set("currency", v as CurrencyCode)}
                >
                  <SelectTrigger aria-label={t("Currency")} className="w-24 shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[...new Set<CurrencyCode>([...currencies, shownCurrency])].map((code) => (
                      <SelectItem key={code} value={code}>
                        {code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="sale-type">
                <T>{"Type (optional)"}</T>
              </Label>
              <Input
                id="sale-type"
                maxLength={60}
                placeholder={t("e.g. Apartment, Townhouse")}
                value={form.propertyType}
                onChange={(e) => set("propertyType", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sale-county">
                <T>{"County"}</T>
              </Label>
              <Input
                id="sale-county"
                maxLength={80}
                placeholder={t("e.g. Nairobi")}
                value={form.county}
                onChange={(e) => set("county", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sale-area">
                <T>{"Area / estate"}</T>
              </Label>
              <Input
                id="sale-area"
                maxLength={120}
                value={form.area}
                onChange={(e) => set("area", e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="sale-beds">
                <T>{"Bedrooms"}</T>
              </Label>
              <Input
                id="sale-beds"
                type="number"
                min={0}
                value={form.bedrooms}
                onChange={(e) => set("bedrooms", e.target.value)}
              />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="sale-baths">
                <T>{"Bathrooms"}</T>
              </Label>
              <Input
                id="sale-baths"
                type="number"
                min={0}
                value={form.bathrooms}
                onChange={(e) => set("bathrooms", e.target.value)}
              />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="sale-size">
                <T>{"Size (m²)"}</T>
              </Label>
              <Input
                id="sale-size"
                type="number"
                min={0}
                value={form.sizeSqm}
                onChange={(e) => set("sizeSqm", e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sale-description">
              <T>{"Description"}</T>
            </Label>
            <Textarea
              id="sale-description"
              rows={4}
              maxLength={5000}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">
              {t("Photos ({n}) — at least {min}", { n: form.photos.length, min: MIN_PHOTOS })}
            </p>
            {form.photos.length > 0 ? (
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {form.photos.map((p) => (
                  <li
                    key={p.url}
                    className="relative aspect-square overflow-hidden rounded-lg border"
                  >
                    {/* biome-ignore lint/performance/noImgElement: uploaded property photos */}
                    <img src={p.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                    <button
                      type="button"
                      aria-label={t("Remove photo")}
                      onClick={() =>
                        set(
                          "photos",
                          form.photos.filter((x) => x.url !== p.url),
                        )
                      }
                      className="absolute right-1 top-1 rounded-full bg-background/90 p-1 shadow"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <label className="inline-flex">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="sr-only"
                aria-label={t("Add photos")}
                disabled={isUploading || form.photos.length >= MAX_PHOTOS}
                onChange={(e) => {
                  void addPhotos(e.target.files);
                  e.target.value = "";
                }}
              />
              <span
                className={`inline-flex cursor-pointer items-center rounded-md border border-input px-3 py-2 text-sm ${isUploading || form.photos.length >= MAX_PHOTOS ? "pointer-events-none opacity-50" : "hover:bg-accent"}`}
              >
                {isUploading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="mr-2 h-4 w-4" />
                )}
                <T>{"Add photos"}</T>
              </span>
            </label>
          </div>

          {live ? (
            <p className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">
              <T>
                {
                  "Saving changes takes the listing off the Marketplace until Custodian Homes checks it again."
                }
              </T>
            </p>
          ) : null}
          {missing.length > 0 ? (
            <p className="text-xs text-muted-foreground">{missing.join(" · ")}</p>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            <T>{"Cancel"}</T>
          </Button>
          <Button onClick={save} disabled={saving || isUploading || missing.length > 0}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            <T>{"Save"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
