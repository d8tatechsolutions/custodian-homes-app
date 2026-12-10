"use client";

import { CheckCircle2, MapPin } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { crmSend, useCrmData } from "@/components/crm/crm-client";
import { amountProps, Field, Loading, useAction } from "@/components/crm/crm-ui";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/client";

/** The public page behind a project or campaign link: about the project and an enquiry form. */
export function ProjectEnquiry({ code, broker }: { code: string; broker: string }) {
  const t = useT();
  const project = useCrmData<{ projectId: string; name: string; location: string }>(
    `/api/v1/crm/public/lead?code=${encodeURIComponent(code)}`,
  );
  const { busy, run } = useAction();
  const [sent, setSent] = useState(false);
  const [f, setF] = useState({
    name: "",
    phone: "",
    email: "",
    unitType: "",
    budget: "",
    message: "",
    website: "",
  });
  const [consent, setConsent] = useState(false);
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [key]: e.target.value });

  if (project.error) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center">
        <h1 className="font-display text-2xl font-semibold">
          <T>{"This link is no longer active."}</T>
        </h1>
        <Button asChild className="mt-6 rounded-full">
          <Link href="/marketplace">
            <T>{"See new developments"}</T>
          </Link>
        </Button>
      </div>
    );
  }
  if (!project.data) return <Loading />;
  const p = project.data;

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold">{p.name}</h1>
        {p.location && (
          <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
            <MapPin className="h-4 w-4" />
            {p.location}
          </p>
        )}
        <Button asChild variant="outline" className="mt-4 rounded-full">
          <Link href={`/marketplace/developments/${p.projectId}`}>
            <T>{"See units and prices"}</T>
          </Link>
        </Button>
      </div>
      {sent ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-success" />
          <p className="mt-2 font-medium">
            <T>{"Thank you. The sales team will call you soon."}</T>
          </p>
        </div>
      ) : (
        <form
          className="space-y-4 rounded-2xl border border-border bg-card p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await crmSend("/api/v1/crm/public/lead", {
                code,
                b: broker || undefined,
                name: f.name,
                phone: f.phone,
                email: f.email || undefined,
                unitType: f.unitType || undefined,
                budget: f.budget ? Number(f.budget) : undefined,
                message: f.message || undefined,
                marketingConsent: consent,
                website: f.website || undefined,
              });
              setSent(true);
            });
          }}
        >
          <h2 className="font-display text-xl">
            <T>{"Ask about a home here"}</T>
          </h2>
          <Field label="Your name">
            <Input value={f.name} onChange={set("name")} autoComplete="name" required />
          </Field>
          <Field label="Mobile number" hint="With the country code, for example +254 712 345 678">
            <Input type="tel" value={f.phone} onChange={set("phone")} autoComplete="tel" required />
          </Field>
          <Field label="Email (optional)">
            <Input type="email" value={f.email} onChange={set("email")} autoComplete="email" />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Home you want (optional)">
              <Input
                value={f.unitType}
                onChange={set("unitType")}
                placeholder={t("For example 2 bedrooms")}
              />
            </Field>
            <Field label="Budget (optional)">
              <Input {...amountProps} value={f.budget} onChange={set("budget")} />
            </Field>
          </div>
          <Field label="Message (optional)">
            <Textarea rows={3} value={f.message} onChange={set("message")} />
          </Field>
          {/* Left empty by people; bots fill it. */}
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="hidden"
            value={f.website}
            onChange={set("website")}
          />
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
            <T>{"Your details go to the developer's sales team so they can answer you. See our"}</T>{" "}
            <Link className="underline" href="/privacy">
              <T>{"Privacy Policy"}</T>
            </Link>
            .
          </p>
          <Button type="submit" className="w-full rounded-full" disabled={busy}>
            <T>{"Send"}</T>
          </Button>
        </form>
      )}
    </div>
  );
}
