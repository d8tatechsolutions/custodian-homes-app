"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useState } from "react";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { isUserFacingError } from "@/lib/public-error";

interface Props {
  /** POST endpoint for the enquiry. */
  endpoint: string;
  heading: string;
  sentText: string;
  privacyText: string;
  /** Extra fields sent with the enquiry (e.g. the broker's `ref`). */
  extra?: Record<string, string>;
}

/**
 * Public enquiry form (name, phone, optional email and message) with a bot
 * honeypot. Used on broker listings and owners' homes for sale.
 */
export function EnquiryForm({ endpoint, heading, sentText, privacyText, extra }: Props) {
  const [form, setForm] = useState({ name: "", phone: "", email: "", message: "", website: "" });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, ...extra }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not send your enquiry");
      setSent(true);
    } catch (err) {
      setError(isUserFacingError(err) ? err.message : "Could not send your enquiry");
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <div
        className="flex items-start gap-2 rounded-xl bg-success/10 p-4 text-sm text-success"
        role="status"
      >
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        <T>{sentText}</T>
      </div>
    );
  }

  return (
    <form onSubmit={send} className="space-y-3" noValidate>
      <p className="font-medium">
        <T>{heading}</T>
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="enq-name">
          <T>{"Your name"}</T>
        </Label>
        <Input
          id="enq-name"
          required
          maxLength={120}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="enq-phone">
          <T>{"Phone"}</T>
        </Label>
        <Input
          id="enq-phone"
          type="tel"
          required
          maxLength={32}
          placeholder="+2547…"
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="enq-email">
          <T>{"Email (optional)"}</T>
        </Label>
        <Input
          id="enq-email"
          type="email"
          maxLength={200}
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="enq-msg">
          <T>{"Message"}</T>
        </Label>
        <Textarea
          id="enq-msg"
          rows={3}
          maxLength={2000}
          value={form.message}
          onChange={(e) => setForm({ ...form, message: e.target.value })}
        />
      </div>
      {/* Honeypot for bots — hidden from people and screen readers. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          <T>{"Website"}</T>
          <input
            tabIndex={-1}
            autoComplete="off"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
          />
        </label>
      </div>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          <T>{error}</T>
        </p>
      ) : null}
      <Button
        type="submit"
        className="w-full rounded-full"
        disabled={sending || !form.name.trim() || form.phone.trim().length < 6}
      >
        {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        <T>{"Send enquiry"}</T>
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        <T>{privacyText}</T>
      </p>
    </form>
  );
}
