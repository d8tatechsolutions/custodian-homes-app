"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { crmSend, useCrmData } from "@/components/crm/crm-client";
import { Choice, Field, Loading, useAction } from "@/components/crm/crm-ui";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

/** Visitors scan the office QR code and check themselves in. */
export function OfficeCheckIn({ code }: { code: string }) {
  const office = useCrmData<{ name: string; projects: { id: string; name: string }[] }>(
    `/api/v1/crm/public/office?code=${encodeURIComponent(code)}`,
  );
  const { busy, run } = useAction();
  const [done, setDone] = useState(false);
  const [f, setF] = useState({ name: "", phone: "", project: "none", purpose: "" });
  const [consent, setConsent] = useState(false);

  if (office.error) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center">
        <h1 className="font-display text-2xl font-semibold">
          <T>{"This code is not valid."}</T>
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          <T>{"Please tell reception you have arrived."}</T>
        </p>
      </div>
    );
  }
  if (!office.data) return <Loading />;
  if (done) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-success" />
        <p className="mt-2 font-medium">
          <T>{"You're checked in. Someone will be with you shortly."}</T>
        </p>
      </div>
    );
  }
  return (
    <form
      className="mx-auto max-w-md space-y-4 rounded-2xl border border-border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await crmSend("/api/v1/crm/public/office", {
            code,
            name: f.name,
            phone: f.phone,
            developmentId: f.project === "none" ? undefined : f.project,
            purpose: f.purpose || undefined,
            marketingConsent: consent,
          });
          setDone(true);
        });
      }}
    >
      <h1 className="font-display text-2xl font-semibold">
        <T>{"Welcome"}</T>
      </h1>
      {office.data.name && <p className="font-medium">{office.data.name}</p>}
      <p className="text-sm text-muted-foreground">
        <T>{"Check in and we'll let the team know you're here."}</T>
      </p>
      <Field label="Your name">
        <Input
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
          autoComplete="name"
          required
        />
      </Field>
      <Field label="Mobile number" hint="With the country code, for example +254 712 345 678">
        <Input
          type="tel"
          value={f.phone}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
          autoComplete="tel"
          required
        />
      </Field>
      {office.data.projects.length > 0 && (
        <Field label="Which project are you here about?">
          <Choice
            value={f.project}
            onChange={(v) => setF({ ...f, project: v })}
            options={[
              ["none", "Something else"],
              ...office.data.projects.map((p) => [p.id, p.name] as const),
            ]}
          />
        </Field>
      )}
      <Field label="Here for (optional)">
        <Input value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} />
      </Field>
      <label htmlFor="crm-consent" className="flex items-start gap-2 text-sm">
        <Checkbox
          id="crm-consent"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5"
        />
        <T>
          {"Send me offers and news about this developer's homes. I can stop them at any time."}
        </T>
      </label>
      <p className="text-xs text-muted-foreground">
        <T>{"Your details go to the developer's team. See our"}</T>{" "}
        <Link className="underline" href="/privacy">
          <T>{"Privacy Policy"}</T>
        </Link>
        .
      </p>
      <Button type="submit" className="w-full rounded-full" disabled={busy}>
        <T>{"Check in"}</T>
      </Button>
    </form>
  );
}
