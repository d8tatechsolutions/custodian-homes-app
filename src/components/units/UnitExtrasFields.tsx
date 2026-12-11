"use client";

import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { PropertyImageManager } from "@/components/property/PropertyImageManager";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  KITCHEN_LABELS,
  KITCHEN_TYPES,
  type KitchenType,
  MAX_UNIT_PHOTOS,
  UNIT_FEATURE_LABELS,
  UNIT_FEATURES,
  type UnitFeature,
} from "@/lib/building";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { useUploadThing } from "@/lib/uploadthing";

interface Props {
  kitchen: KitchenType | null;
  onKitchenChange: (next: KitchenType | null) => void;
  features: UnitFeature[];
  onFeaturesChange: (next: UnitFeature[]) => void;
  photos: string[];
  onPhotosChange: (next: string[]) => void;
  disabled?: boolean;
}

const lines = (value: string) =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/**
 * A home's features (balcony, en-suite…) and its own photos (client sketch
 * review, 2026-12-11). Photos upload like the property's; on a home that is on
 * Find a Home they go through the automatic listing check when saved.
 */
export function UnitExtrasFields({
  kitchen,
  onKitchenChange,
  features,
  onFeaturesChange,
  photos,
  onPhotosChange,
  disabled = false,
}: Props) {
  const t = useT();
  const fileRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState(0);
  const { startUpload, isUploading } = useUploadThing("propertyImages", {
    onUploadProgress: setProgress,
    onClientUploadComplete: (res) => {
      const added = res.map((file) => file.ufsUrl);
      onPhotosChange([...new Set([...photos, ...added])].slice(0, MAX_UNIT_PHOTOS));
      setProgress(0);
    },
    onUploadError: (error) => {
      setProgress(0);
      toast.error(t("Image upload failed"), {
        description: isUserFacingError(error) ? error.message : undefined,
      });
    },
  });
  const full = photos.length >= MAX_UNIT_PHOTOS;

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="unit-kitchen">
          <T>{"Kitchen"}</T>
        </Label>
        <Select
          value={kitchen ?? "none"}
          disabled={disabled}
          onValueChange={(v) => onKitchenChange(v === "none" ? null : (v as KitchenType))}
        >
          <SelectTrigger id="unit-kitchen">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">
              <T>{"Not said"}</T>
            </SelectItem>
            {KITCHEN_TYPES.map((k) => (
              <SelectItem key={k} value={k}>
                <T>{KITCHEN_LABELS[k]}</T>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>
          <T>{"Features"}</T>
        </Label>
        <div className="flex flex-wrap gap-1.5">
          {UNIT_FEATURES.map((feature) => {
            const on = features.includes(feature);
            return (
              <button
                key={feature}
                type="button"
                disabled={disabled}
                aria-pressed={on}
                onClick={() =>
                  onFeaturesChange(
                    on ? features.filter((f) => f !== feature) : [...features, feature],
                  )
                }
                className={`rounded-md border px-2 py-1 text-xs transition-colors disabled:opacity-50 ${
                  on
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                <T>{UNIT_FEATURE_LABELS[feature]}</T>
              </button>
            );
          })}
        </div>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label>
            <T>{"Photos of this home"}</T>
          </Label>
          <span className="text-xs text-muted-foreground">
            {photos.length}/{MAX_UNIT_PHOTOS}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          <T>{"Optional. Without its own photos, the home shows the property's."}</T>
        </p>
        {photos.length > 0 && (
          <PropertyImageManager
            value={photos.join("\n")}
            onChange={(next) => onPhotosChange(lines(next))}
            disabled={disabled}
          />
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = "";
            if (files.length === 0) return;
            setProgress(0);
            await startUpload(files.slice(0, MAX_UNIT_PHOTOS - photos.length));
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || isUploading || full}
          onClick={() => fileRef.current?.click()}
        >
          {isUploading && <Loader2 className="h-4 w-4 animate-spin" />}
          {isUploading ? t("Uploading… {percent}%", { percent: progress }) : t("Upload images")}
        </Button>
      </div>
    </div>
  );
}
