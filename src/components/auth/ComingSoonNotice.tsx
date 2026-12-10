"use client";

import { Globe2, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n/client";

type Choice = "owner" | "manager" | "developer" | "broker";

/**
 * Shown instead of "Create account" when a business account is chosen with a
 * mobile number outside Kenya and Somalia (decision 2026-12-10). The person can
 * leave an email to hear when their country opens, or sign up as a Member.
 */
export const ComingSoonNotice = ({
  choice,
  dial,
  email,
  onUseMember,
}: {
  choice: Choice;
  dial: string;
  email: string;
  onUseMember?: () => void;
}) => {
  const t = useT();
  const [address, setAddress] = useState(email);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const notify = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/v1/launch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: address.trim(), choice, dial }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(t(body.error ?? "Could not save your email"));
        return;
      }
      setSaved(true);
    } catch {
      toast.error(t("Could not save your email"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="status"
      className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 text-sm"
    >
      <p className="flex items-center gap-2 font-medium text-foreground">
        <Globe2 className="h-4 w-4 shrink-0 text-primary" />
        {t("Coming soon to your country")}
      </p>
      <p className="text-muted-foreground">
        {t(
          "Business accounts open in Kenya and Somalia first. Use a Kenyan (+254) or Somali (+252) mobile number, or leave your email and we'll tell you when your country opens.",
        )}
      </p>
      {saved ? (
        <p className="font-medium text-foreground">
          {t("Thank you. We'll email you when we open in your country.")}
        </p>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="coming-soon-email">{t("Email")}</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="coming-soon-email"
              type="email"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="you@example.com"
              className="flex-1"
            />
            <Button
              type="button"
              className="rounded-full"
              disabled={saving || !address.trim()}
              onClick={notify}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("Notify me")}
            </Button>
          </div>
        </div>
      )}
      {onUseMember && (
        <Button type="button" variant="link" className="h-auto p-0" onClick={onUseMember}>
          {t("Looking for a home? Sign up as a Member instead")}
        </Button>
      )}
    </div>
  );
};
