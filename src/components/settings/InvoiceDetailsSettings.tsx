"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { useUploadThing } from "@/lib/uploadthing";

interface Profile {
  businessName: string;
  address: string;
  phone: string;
  email: string;
  taxPin: string;
  logoUrl: string;
}

const EMPTY: Profile = {
  businessName: "",
  address: "",
  phone: "",
  email: "",
  taxPin: "",
  logoUrl: "",
};

/**
 * Settings → Invoice details (client decision INV-9): the name, contact
 * details and logo printed on the PDF invoices and receipts tenants get.
 * On a property you manage for someone, your details are used.
 */
export function InvoiceDetailsSettings() {
  const t = useT();
  const [form, setForm] = useState<Profile | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { startUpload, isUploading } = useUploadThing("invoiceLogo", {
    onClientUploadComplete: (res) => {
      const url = res[0]?.ufsUrl;
      if (url) setForm((current) => (current ? { ...current, logoUrl: url } : current));
    },
    onUploadError: (error) => {
      toast.error(t("Upload failed"), {
        description: isUserFacingError(error) ? t(error.message) : undefined,
      });
    },
  });

  useEffect(() => {
    let ignore = false;
    fetch("/api/v1/me/invoice-profile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { data: EMPTY }))
      .then((json) => !ignore && setForm({ ...EMPTY, ...(json.data ?? {}) }))
      .catch(() => !ignore && setForm(EMPTY));
    return () => {
      ignore = true;
    };
  }, []);

  if (!form) {
    return (
      <p className="text-sm text-muted-foreground">
        <T>{"Loading…"}</T>
      </p>
    );
  }

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/v1/me/invoice-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save the details");
      toast.success(t("Invoice details saved"));
    } catch (err) {
      toast.error(t("Could not save the details"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof Profile, label: string, max: number, type = "text") => (
    <div className="space-y-1">
      <Label htmlFor={`inv-${key}`}>{t(label)}</Label>
      <Input
        id={`inv-${key}`}
        type={type}
        maxLength={max}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4">
        {form.logoUrl ? (
          // biome-ignore lint/performance/noImgElement: the owner's own uploaded logo, shown small
          <img
            src={form.logoUrl}
            alt={t("Your logo")}
            className="h-14 w-14 shrink-0 rounded-xl border border-border object-contain"
          />
        ) : (
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-dashed border-border text-[10px] text-muted-foreground">
            <T>{"Logo"}</T>
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs text-muted-foreground">
            <T>{"PNG or JPEG, up to 2 MB. Shown at the top of invoices and receipts."}</T>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full"
              disabled={isUploading}
              onClick={() => fileRef.current?.click()}
            >
              <T>{isUploading ? "Uploading…" : form.logoUrl ? "Change logo" : "Upload logo"}</T>
            </Button>
            {form.logoUrl && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="rounded-full"
                onClick={() => setForm({ ...form, logoUrl: "" })}
              >
                <T>{"Remove"}</T>
              </Button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length > 0) void startUpload(files);
              e.target.value = "";
            }}
          />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {field("businessName", "Business name", 120)}
        {field("phone", "Phone", 40, "tel")}
        {field("email", "Email", 200, "email")}
        {field("taxPin", "KRA PIN (optional)", 40)}
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="inv-address">{t("Address")}</Label>
          <Textarea
            id="inv-address"
            maxLength={300}
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        <T>{"Empty fields are left off. Without a business name, your account name is used."}</T>
      </p>
      <div className="flex justify-end">
        <Button
          className="rounded-full"
          disabled={saving || isUploading}
          onClick={() => void save()}
        >
          <T>{"Save"}</T>
        </Button>
      </div>
    </div>
  );
}
