"use client";

import { CheckCircle2, ChevronRight, Clock, Lock, Save } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import {
  type KycPage,
  kycHref,
  kycPages,
  type SettingsRole,
  settingsBase,
} from "@/components/settings/settings-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { maskIdNumber } from "@/lib/kyc";
import { normalizeNationalId } from "@/lib/phone";
import { isUserFacingError } from "@/lib/public-error";
import { cn } from "@/lib/utils";
import {
  BUSINESS_STATUS_LABELS,
  DOCUMENT_STATUS_LABELS,
  documentTone,
  type KycData,
  type Tone,
  useKyc,
} from "./use-kyc";

const TONE_CLASSES: Record<Tone, string> = {
  good: "bg-success/10 text-success",
  waiting: "bg-warning/10 text-warning",
  todo: "bg-primary/10 text-primary",
  muted: "bg-muted text-muted-foreground",
};

export function StatusChip({ tone, children }: { tone: Tone; children: string }) {
  const t = useT();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
        TONE_CLASSES[tone],
      )}
    >
      {t(children)}
    </span>
  );
}

/** The status shown beside each KYC page in the list. */
function pageStatus(page: KycPage, data: KycData): { tone: Tone; label: string } {
  switch (page.key) {
    case "id":
      if (data.idNumber.locked) return { tone: "good", label: "Checked" };
      if (data.idNumber.value) return { tone: "good", label: "Added" };
      return data.idNumber.needed
        ? { tone: "todo", label: "Needed to verify" }
        : { tone: "muted", label: "Optional" };
    case "contact":
      return data.email.confirmed
        ? { tone: "good", label: "Email confirmed" }
        : { tone: "muted", label: "No email" };
    case "documents": {
      const status = data.documents?.status ?? "none";
      return {
        tone: documentTone(status),
        label: DOCUMENT_STATUS_LABELS[status] ?? "Not sent",
      };
    }
    case "business": {
      const status = data.business?.status ?? "none";
      return {
        tone: documentTone(status),
        label: BUSINESS_STATUS_LABELS[status] ?? "Not set up",
      };
    }
  }
}

/** Settings → Identity & verification: each sub-page with where it stands. */
export function KycIndex({ role }: { role: SettingsRole }) {
  const t = useT();
  const { data, error } = useKyc();
  const pages = kycPages(role);

  if (error) return <LoadError message="Could not load your details" />;

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
      <ul className="divide-y divide-border">
        {pages.map((page) => {
          const Icon = page.icon;
          const status = data ? pageStatus(page, data) : null;
          return (
            <li key={page.key}>
              <Link
                href={kycHref(role, page)}
                className="flex items-center gap-3 px-4 py-4 transition-colors hover:bg-muted/60 sm:px-5"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-foreground">{t(page.title)}</span>
                    {status ? <StatusChip tone={status.tone}>{status.label}</StatusChip> : null}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">
                    {t(page.description)}
                  </span>
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
      {children}
    </section>
  );
}

function Loading() {
  return (
    <p className="text-sm text-muted-foreground">
      <T>{"Loading…"}</T>
    </p>
  );
}

/** KYC → ID number: add, change or remove it, unless it has been checked. */
export function KycIdNumber({ role }: { role: SettingsRole }) {
  const t = useT();
  const { data, error, setData } = useKyc();
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setValue(data.idNumber.value);
  }, [data]);

  if (error) return <LoadError message="Could not load your details" />;
  if (!data) return <Loading />;

  const { locked, needed } = data.idNumber;
  const unchanged = normalizeNationalId(value) === normalizeNationalId(data.idNumber.value);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || unchanged) return;
    setSaving(true);
    try {
      const res = await fetch("/api/v1/users/me/kyc", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idNumber: normalizeNationalId(value) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save your ID number");
      setData(json.data as KycData);
      toast.success(t(normalizeNationalId(value) ? "ID number saved" : "ID number removed"));
    } catch (err) {
      toast.error(t("Could not save your ID number"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  if (locked) {
    return (
      <Card>
        <div className="flex gap-3">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
          <div className="min-w-0 space-y-1 text-sm">
            <p className="font-medium">
              <T>{"Your ID number has been checked"}</T>
            </p>
            <p className="font-mono text-base tracking-wider">
              {maskIdNumber(data.idNumber.value) || "—"}
            </p>
            <p className="text-muted-foreground">
              <T>
                {
                  "It was checked when your account was verified, so it can't be changed here. Email us to change it."
                }
              </T>
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <form onSubmit={save} className="space-y-4">
        <p className="text-sm text-muted-foreground">
          <T>
            {needed
              ? role === "broker"
                ? "Custodian Homes needs your ID number to check your broker account."
                : "Custodian Homes needs your ID number to verify your account before anything you list goes public."
              : "Optional. Add it if a property team asks for it."}
          </T>
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="kyc-id-number">{t("National ID or passport number")}</Label>
          <Input
            id="kyc-id-number"
            value={value}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(event) => setValue(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("Stored encrypted. Never shown to other users.")}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            type="submit"
            className="w-full rounded-full sm:w-auto"
            disabled={saving || unchanged}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {t(saving ? "Saving…" : "Save")}
          </Button>
          {needed && role === "admin" ? (
            <Button asChild variant="ghost" className="w-full rounded-full sm:w-auto">
              <Link href={`${settingsBase(role)}/kyc/documents`}>
                {t("Verification documents")}
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  );
}

function Row({
  label,
  value,
  chip,
  note,
}: {
  label: string;
  value: string;
  chip: React.ReactNode;
  note?: React.ReactNode;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">{t(label)}</p>
        <p className="break-all text-sm text-muted-foreground">{value}</p>
        {note}
      </div>
      <div className="shrink-0">{chip}</div>
    </div>
  );
}

/** KYC → Email and mobile: whether each is confirmed (mobile: not by code yet). */
export function KycContact({ role }: { role: SettingsRole }) {
  const t = useT();
  const { data, error } = useKyc();

  if (error) return <LoadError message="Could not load your details" />;
  if (!data) return <Loading />;

  const profileHref = `${settingsBase(role)}/profile`;

  return (
    <Card>
      <div className="divide-y divide-border">
        <Row
          label="Email address"
          value={data.email.address || t("No email on this account")}
          chip={
            data.email.confirmed ? (
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                <StatusChip tone="good">Confirmed</StatusChip>
              </span>
            ) : (
              <StatusChip tone="muted">Not confirmed</StatusChip>
            )
          }
          note={
            data.email.confirmed && data.email.confirmedAt ? (
              <p className="text-xs text-muted-foreground">
                {t("Confirmed on {date}", { date: formatDate(data.email.confirmedAt) })}
              </p>
            ) : null
          }
        />
        <Row
          label="Mobile number"
          value={data.phone.number || t("No mobile number yet")}
          chip={
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <StatusChip tone="muted">Not confirmed</StatusChip>
            </span>
          }
          note={
            <p className="text-xs text-muted-foreground">
              {t("Mobile numbers are not confirmed by code yet.")}{" "}
              <Link
                href={profileHref}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                {t("Change it in Profile")}
              </Link>
            </p>
          }
        />
      </div>
    </Card>
  );
}
