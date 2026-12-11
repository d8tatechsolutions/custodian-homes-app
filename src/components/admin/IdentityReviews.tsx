"use client";

import { Check, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { countryName } from "@/lib/country-name";
import { formatDate } from "@/lib/format";
import { useLanguage, useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

type Review = {
  sessionId: string;
  purpose: string;
  reasons: string[];
  documentType: string;
  last4: string;
  documentCountry: string;
  startedFrom: string;
  name: string;
  email: string;
  role: string;
  at: string;
};

const PURPOSE_LABELS: Record<string, string> = {
  account: "Account",
  broker: "Broker",
  tenant: "Tenant",
  buyer: "Home buyer",
};

const REASON_LABELS: Record<string, string> = {
  document_used_on_another_account: "This document was already used on another account",
};

/** System admin: identity checks waiting for a person to approve or reject. */
export function IdentityReviews() {
  const t = useT();
  const language = useLanguage();
  const [rows, setRows] = useState<Review[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/v1/identity/reviews", { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(true);
      return;
    }
    setError(false);
    setRows(json.data as Review[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (sessionId: string, approve: boolean) => {
    if (busy) return;
    setBusy(sessionId);
    try {
      const res = await fetch("/api/v1/identity/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, approve }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save the decision");
      toast.success(t(approve ? "Identity approved" : "Identity rejected"));
      await load();
    } catch (err) {
      toast.error(t("Could not save the decision"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusy("");
    }
  };

  if (error) return <LoadError message="Could not load identity checks" />;
  if (!rows)
    return (
      <p className="text-sm text-muted-foreground">
        <T>{"Loading…"}</T>
      </p>
    );
  if (rows.length === 0)
    return (
      <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        <T>{"Nothing is waiting."}</T>
      </p>
    );

  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li
          key={r.sessionId}
          className="rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1 text-sm">
              <p className="font-medium">{r.name || t("Buyer without an account")}</p>
              {r.email ? <p className="break-all text-muted-foreground">{r.email}</p> : null}
              <p className="text-muted-foreground">
                {t(PURPOSE_LABELS[r.purpose] ?? "Account")}
                {r.documentType ? ` · ${r.documentType}` : ""}
                {r.documentCountry ? ` · ${countryName(r.documentCountry, language)}` : ""}
                {r.last4 ? ` · ••••${r.last4}` : ""}
                {` · ${formatDate(r.at)}`}
              </p>
              {r.startedFrom ? (
                <p className="text-muted-foreground">
                  {t("The check was started from {country}, not the document's country.", {
                    country: countryName(r.startedFrom, language),
                  })}
                </p>
              ) : null}
              {r.reasons.length > 0 ? (
                <ul className="list-disc pl-5 text-muted-foreground">
                  {r.reasons.map((reason) => (
                    <li key={reason}>{t(REASON_LABELS[reason] ?? "Needs a person to check")}</li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                size="sm"
                className="flex-1 rounded-full sm:flex-none"
                disabled={busy === r.sessionId}
                onClick={() => void decide(r.sessionId, true)}
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                {t("Approve")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="flex-1 rounded-full sm:flex-none"
                disabled={busy === r.sessionId}
                onClick={() => void decide(r.sessionId, false)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
                {t("Reject")}
              </Button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
