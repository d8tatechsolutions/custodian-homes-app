"use client";

import { Megaphone, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

/**
 * System admin: a one-off email to everyone who switched Marketing emails on
 * (each with a one-click unsubscribe). Asks for confirmation with the audience size.
 */
export function MarketingAnnouncementCard() {
  const t = useT();
  const [audience, setAudience] = useState<number | null>(null);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetch("/api/v1/admin/marketing-announcement")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { data?: { audience?: number } } | null) => setAudience(b?.data?.audience ?? 0))
      .catch(() => setAudience(0));
  }, []);

  const ready = subject.trim().length >= 3 && message.trim().length >= 10;

  const send = async () => {
    setSending(true);
    try {
      const res = await fetch("/api/v1/admin/marketing-announcement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: subject.trim(), message: message.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        data?: { sent: number; configured: boolean };
      };
      if (!res.ok) throw new Error(body.error || "Could not send");
      if (!body.data?.configured)
        toast.error(t("Email isn't set up on the server, so nothing was sent."));
      else {
        toast.success(
          body.data.sent === 1
            ? t("Sent to 1 person")
            : t("Sent to {count} people", { count: body.data.sent }),
        );
        setSubject("");
        setMessage("");
      }
    } catch (cause) {
      toast.error(isUserFacingError(cause) ? cause.message : t("Could not send"));
    } finally {
      setSending(false);
      setConfirming(false);
    }
  };

  return (
    <section className="mb-6 rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Megaphone className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold">
            <T>{"Email announcement"}</T>
          </h2>
          <p className="text-sm text-muted-foreground">
            <T>{"Goes only to people who turned on Marketing emails"}</T>
            {audience === null ? "" : ` (${audience} right now)`}
            <T>
              {
                ". Each email has a one-click unsubscribe. The Monday new-homes email is sent automatically."
              }
            </T>
          </p>
        </div>
      </div>
      <div className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="mkt-subject">
            <T>{"Subject"}</T>
          </Label>
          <Input
            id="mkt-subject"
            maxLength={120}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mkt-message">
            <T>{"Message"}</T>
          </Label>
          <Textarea
            id="mkt-message"
            rows={6}
            maxLength={5000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            <T>{"Plain text. A blank line starts a new paragraph."}</T>
          </p>
        </div>
        <Button
          className="w-full rounded-full sm:w-auto"
          disabled={!ready || sending || !audience}
          onClick={() => setConfirming(true)}
        >
          <Send className="h-4 w-4" /> <T>{"Send announcement"}</T>
        </Button>
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>{"Send to"}</T> {audience ?? 0} <T>{"people?"}</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              “{subject.trim()}
              <T>{"” goes out now by email. This can't be undone."}</T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sending}>
              <T>{"Cancel"}</T>
            </AlertDialogCancel>
            <AlertDialogAction disabled={sending} onClick={() => void send()}>
              <T>{sending ? "Sending…" : "Send"}</T>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
