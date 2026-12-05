"use client";

import { CheckCircle2, Clock, FileText, Loader2, ShieldAlert, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { useUploadThing } from "@/lib/uploadthing";
import { DOCUMENT_KINDS, DOCUMENT_LABELS, type VerificationDocumentKind } from "@/lib/verification";

interface Doc {
  kind: VerificationDocumentKind;
  url: string;
  name: string;
}

interface Verification {
  status: "none" | "pending" | "verified" | "rejected";
  accountType: string;
  legalName: string;
  registrationNumber: string;
  earbNumber: string;
  documents: Doc[];
  note: string;
  missing: VerificationDocumentKind[][];
  idNumberAdded: boolean;
}

const INTRO: Record<string, string> = {
  owner:
    "Send a photo or PDF of your ID and of your title deed (or sale agreement). We check them before your homes can go public.",
  manager:
    "Send your business registration and your EARB certificate, with the numbers. We check them before properties you list can go public.",
  developer:
    "Send your business registration certificate and number. We check it before your projects can go public.",
};

/**
 * Verification for owners, property managers and developers (decision
 * 2026-12-03): until Custodian Homes has checked the documents, everything
 * works privately but nothing goes public.
 */
export function VerificationSettings() {
  const t = useT();
  const [data, setData] = useState<Verification | null>(null);
  const [form, setForm] = useState({ legalName: "", registrationNumber: "", earbNumber: "" });
  const [docs, setDocs] = useState<Doc[]>([]);
  const [kind, setKind] = useState<VerificationDocumentKind>("id");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { startUpload, isUploading } = useUploadThing("verificationDocs", {
    onClientUploadComplete: (res) => {
      setDocs((current) => [
        ...current,
        ...res.map((file) => ({ kind, url: file.ufsUrl, name: file.name })),
      ]);
    },
    onUploadError: (error) => {
      toast.error(t("Upload failed"), {
        description: isUserFacingError(error) ? t(error.message) : undefined,
      });
    },
  });

  const load = useCallback(async () => {
    const res = await fetch("/api/v1/users/me/verification", { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return;
    const v = json.data as Verification;
    setData(v);
    setForm({
      legalName: v.legalName,
      registrationNumber: v.registrationNumber,
      earbNumber: v.earbNumber,
    });
    setDocs(v.documents.map((d) => ({ kind: d.kind, url: d.url, name: d.name })));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    return (
      <p className="text-sm text-muted-foreground">
        <T>{"Loading…"}</T>
      </p>
    );
  }

  const locked = data.status === "pending" || data.status === "verified";
  const accountType = data.accountType || "owner";

  const save = async (submit: boolean) => {
    setSaving(true);
    try {
      const res = await fetch("/api/v1/users/me/verification", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, documents: docs, submit }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save your documents");
      toast.success(
        t(submit ? "Sent. We will let you know when it is checked." : "Saved. Send it when ready."),
      );
      await load();
    } catch (err) {
      toast.error(t("Could not save your documents"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {data.status === "verified" && (
        <div className="flex gap-3 rounded-2xl border border-success/30 bg-success/10 p-4 text-sm">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
          <p>
            <T>{"Your account is verified. Your listings can go public."}</T>
          </p>
        </div>
      )}
      {data.status === "pending" && (
        <div className="flex gap-3 rounded-2xl border border-warning/30 bg-warning/10 p-4 text-sm">
          <Clock className="h-5 w-5 shrink-0 text-warning" />
          <p>
            <T>
              {
                "Custodian Homes is checking your documents. You can keep working; nothing goes public until it is done."
              }
            </T>
          </p>
        </div>
      )}
      {data.status === "rejected" && (
        <div className="flex gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm">
          <ShieldAlert className="h-5 w-5 shrink-0 text-destructive" />
          <div>
            <p className="font-medium">
              <T>{"Not approved yet"}</T>
            </p>
            {data.note ? <p className="mt-1">{data.note}</p> : null}
            <p className="mt-1 text-muted-foreground">
              <T>{"Update your documents and send them again."}</T>
            </p>
          </div>
        </div>
      )}
      {data.status === "none" && (
        <p className="text-sm text-muted-foreground">
          <T>{INTRO[accountType] ?? INTRO.owner}</T>
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="v-name">
            {t(accountType === "owner" ? "Full legal name" : "Registered business name")}
          </Label>
          <Input
            id="v-name"
            value={form.legalName}
            maxLength={150}
            disabled={locked}
            onChange={(e) => setForm({ ...form, legalName: e.target.value })}
          />
        </div>
        {accountType !== "owner" && (
          <div className="space-y-2">
            <Label htmlFor="v-reg">{t("Business registration number")}</Label>
            <Input
              id="v-reg"
              value={form.registrationNumber}
              maxLength={60}
              disabled={locked}
              onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })}
            />
          </div>
        )}
        {accountType === "manager" && (
          <div className="space-y-2">
            <Label htmlFor="v-earb">{t("EARB registration number")}</Label>
            <Input
              id="v-earb"
              value={form.earbNumber}
              maxLength={60}
              disabled={locked}
              onChange={(e) => setForm({ ...form, earbNumber: e.target.value })}
            />
          </div>
        )}
      </div>

      <div className="space-y-3">
        <h3 className="font-medium">
          <T>{"Documents"}</T>
        </h3>
        {docs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"No documents yet."}</T>
          </p>
        ) : (
          <ul className="space-y-2">
            {docs.map((doc, index) => (
              <li
                key={doc.url}
                className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm"
              >
                <a
                  href={doc.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="flex min-w-0 items-center gap-2 hover:underline"
                >
                  <FileText className="h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {t(DOCUMENT_LABELS[doc.kind])}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{doc.name}</span>
                  </span>
                </a>
                {!locked && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("Remove")}
                    onClick={() => setDocs(docs.filter((_, i) => i !== index))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {(data.missing.length > 0 || !data.idNumberAdded) && !locked && (
          <div className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">
              <T>{"Still needed"}</T>
            </p>
            <ul className="mt-1 list-disc pl-4">
              {data.idNumberAdded ? null : (
                <li>
                  <Link
                    href="/dashboard/admin/settings/kyc/id"
                    className="font-medium text-foreground underline underline-offset-4"
                  >
                    {t("Your ID number")}
                  </Link>
                </li>
              )}
              {data.missing.map((group) => (
                <li key={group.join("|")}>
                  {group.map((k) => t(DOCUMENT_LABELS[k])).join(` ${t("or")} `)}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!locked && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-2">
              <Label>{t("Document")}</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as VerificationDocumentKind)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DOCUMENT_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(DOCUMENT_LABELS[k])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length) void startUpload(files);
                e.target.value = "";
              }}
            />
            <Button
              variant="outline"
              className="rounded-full"
              disabled={isUploading || docs.length >= 10}
              onClick={() => fileRef.current?.click()}
            >
              {isUploading ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Upload className="mr-1 h-4 w-4" />
              )}
              <T>{"Upload a photo or PDF"}</T>
            </Button>
          </div>
        )}
      </div>

      {!locked && (
        <div className="grid grid-cols-1 gap-2 sm:flex sm:justify-end">
          <Button
            variant="outline"
            className="rounded-full"
            disabled={saving || isUploading}
            onClick={() => void save(false)}
          >
            <T>{"Save"}</T>
          </Button>
          <Button
            className="rounded-full"
            disabled={saving || isUploading}
            onClick={() => void save(true)}
          >
            <T>{"Send for checking"}</T>
          </Button>
        </div>
      )}
    </div>
  );
}
