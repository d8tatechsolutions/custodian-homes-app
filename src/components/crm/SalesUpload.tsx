"use client";

import { Loader2, Upload } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { useUploadThing } from "@/lib/uploadthing";

/** Uploads sale papers or photos (images up to 4 MB, PDFs up to 8 MB). */
export function SalesUpload({
  onUploaded,
  label = "Upload",
  accept = "image/*,application/pdf",
  multiple = false,
  disabled,
}: {
  onUploaded: (files: { url: string; name: string }[]) => void;
  label?: string;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const { startUpload, isUploading } = useUploadThing("salesDocs", {
    onClientUploadComplete: (res) => {
      const files = res.map((r) => ({ url: r.ufsUrl, name: r.name })).filter((f) => Boolean(f.url));
      if (files.length) onUploaded(files);
    },
    onUploadError: (error) => {
      toast.error(t("Upload failed"), {
        description: isUserFacingError(error) ? t(error.message) : undefined,
      });
    },
  });
  return (
    <>
      <input
        ref={input}
        type="file"
        className="hidden"
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length > 0) void startUpload(files);
        }}
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || isUploading}
        onClick={() => input.current?.click()}
      >
        {isUploading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Upload className="h-4 w-4" />
        )}
        <T>{label}</T>
      </Button>
    </>
  );
}
