"use client";

import { ScanFace } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { countryName } from "@/lib/country-name";
import { formatDate } from "@/lib/format";
import { useLanguage, useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

type Mine = {
  enabled: boolean;
  status: string;
  documentType: string;
  last4: string;
  verifiedAt: string | null;
  country?: { code: string; source: "id" | "phone" | "" };
};

const STATUS_TEXT: Record<string, string> = {
  none: "Not checked yet",
  started: "Started; finish it on the page that opened",
  in_review: "Waiting for a person to check it",
  verified: "Verified",
  failed: "Not verified; you can try again",
};

/**
 * Settings → Identity & verification → ID number: an optional identity check
 * with Didit (photo of an ID plus a selfie). The result arrives by webhook; we
 * keep only the status, the document type and the last 4 characters.
 */
export function IdentityCheckCard() {
  const t = useT();
  const language = useLanguage();
  const [mine, setMine] = useState<Mine | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/v1/identity", { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (res.ok) setMine(json.data as Mine);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const country = mine?.country?.code ? (
    <p className="mt-4 rounded-2xl border border-border bg-card p-5 text-sm shadow-soft sm:p-6">
      <span className="font-medium">
        {t("Your country: {country}", { country: countryName(mine.country.code, language) })}
      </span>
      <span className="block text-muted-foreground">
        {t(
          mine.country.source === "id"
            ? "From the ID you were verified with."
            : "From your mobile number, until you are verified with an ID.",
        )}
      </span>
    </p>
  ) : null;

  if (!mine?.enabled) return country;

  const start = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/v1/identity", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "The identity check could not start");
      const url = String(json.data?.url ?? "");
      if (!/^https:\/\//.test(url)) throw new Error("The identity check could not start");
      window.location.assign(url);
    } catch (err) {
      toast.error(t("The identity check could not start"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
      setBusy(false);
    }
  };

  const verified = mine.status === "verified";
  const canStart = !verified && mine.status !== "in_review";

  return (
    <>
      {country}
      <section className="mt-4 rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
        <div className="flex gap-3">
          <ScanFace className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-2 text-sm">
            <p className="font-medium">
              <T>{"Identity check"}</T>
            </p>
            <p className="text-muted-foreground">
              <T>
                {
                  "Take a photo of your ID and a selfie. A developer may ask for this before you buy a home. We keep only the result, the document type and its last 4 characters."
                }
              </T>
            </p>
            <p>
              <span className="font-medium">
                {t(STATUS_TEXT[mine.status] ?? "Not checked yet")}
              </span>
              {verified && mine.last4 ? (
                <span className="ml-2 font-mono text-muted-foreground">••••{mine.last4}</span>
              ) : null}
            </p>
            {verified && mine.verifiedAt ? (
              <p className="text-xs text-muted-foreground">{formatDate(mine.verifiedAt)}</p>
            ) : null}
            {canStart ? (
              <Button
                type="button"
                className="w-full rounded-full sm:w-auto"
                disabled={busy}
                onClick={() => void start()}
              >
                {t(busy ? "Opening…" : mine.status === "none" ? "Check my identity" : "Try again")}
              </Button>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}
