"use client";

import { Camera, Loader2, X } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { useUploadThing } from "@/lib/uploadthing";

const MAX_PHOTOS = 3;

/** A complaint's photos, small; each opens full size. */
export function ComplaintPhotos({ urls }: { urls: string[] }) {
  const t = useT();
  return (
    <ul className="grid max-w-xs grid-cols-3 gap-2">
      {urls.map((url) => (
        <li key={url} className="overflow-hidden rounded-lg border border-border">
          <a href={url} target="_blank" rel="noopener noreferrer" className="block aspect-square">
            {/* biome-ignore lint/performance/noImgElement: user uploads from an external CDN */}
            <img
              src={url}
              alt={t("Photo of the problem")}
              className="h-full w-full object-cover"
              loading="lazy"
            />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Adds up to three photos of the problem to a complaint. */
export function ComplaintPhotosField({
  urls,
  onChange,
}: {
  urls: string[];
  onChange: (urls: string[]) => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const { startUpload, isUploading } = useUploadThing("complaintPhotos", {
    onClientUploadComplete: (res) => {
      onChange([...urls, ...res.map((r) => r.ufsUrl).filter(Boolean)].slice(0, MAX_PHOTOS));
    },
    onUploadError: (error) => {
      toast.error(t("Upload failed"), {
        description: isUserFacingError(error) ? t(error.message) : undefined,
      });
    },
  });
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium text-muted-foreground">
        <T>{"Photos (optional)"}</T>
      </div>
      {urls.length > 0 && (
        <ul className="grid max-w-xs grid-cols-3 gap-2">
          {urls.map((url) => (
            <li key={url} className="relative overflow-hidden rounded-lg border border-border">
              {/* biome-ignore lint/performance/noImgElement: user uploads from an external CDN */}
              <img
                src={url}
                alt={t("Photo of the problem")}
                className="aspect-square w-full object-cover"
              />
              <button
                type="button"
                aria-label={t("Remove photo")}
                onClick={() => onChange(urls.filter((other) => other !== url))}
                className="absolute right-1 top-1 rounded-full bg-background/90 p-1"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS - urls.length);
          e.target.value = "";
          if (files.length > 0) void startUpload(files);
        }}
      />
      {urls.length < MAX_PHOTOS && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-full"
          disabled={isUploading}
          onClick={() => input.current?.click()}
        >
          {isUploading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Camera className="h-4 w-4" aria-hidden="true" />
          )}
          <T>{"Add photos"}</T>
        </Button>
      )}
    </div>
  );
}
