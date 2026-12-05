"use client";

import { Save } from "lucide-react";
import { useEffect, useState } from "react";
import { CountryCodeSelect } from "@/components/account/CountryCodeSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { AuthUser, ProfilePatch } from "@/hooks/use-auth";
import { useT } from "@/lib/i18n/client";
import { DEFAULT_COUNTRY, isValidMobile, parsePhone, toE164 } from "@/lib/phone";

interface AccountDetailsFormProps {
  user: AuthUser | null;
  onSave: (patch: ProfilePatch) => Promise<boolean>;
  /** Shows the first-password field (an invited account that just opened its email link). */
  canSetPassword?: boolean;
}

/**
 * Editable contact details for the signed-in account: name, mobile number (with
 * country code) and an optional separate WhatsApp number. The ID number is in
 * Settings, Identity & verification (decision 2026-12-05).
 */
export const AccountDetailsForm = ({
  user,
  onSave,
  canSetPassword = false,
}: AccountDetailsFormProps) => {
  const [name, setName] = useState(user?.name ?? "");
  const [dial, setDial] = useState(DEFAULT_COUNTRY.dial);
  const [national, setNational] = useState("");
  const [sameWhatsapp, setSameWhatsapp] = useState(true);
  const [waDial, setWaDial] = useState(DEFAULT_COUNTRY.dial);
  const [waNational, setWaNational] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const t = useT();

  // Re-seed the fields whenever the underlying account changes (initial load,
  // or right after a save refreshes the auth context).
  useEffect(() => {
    if (!user) return;
    const phone = parsePhone(user.phone ?? "");
    const whatsapp = parsePhone(user.whatsapp ?? "");
    setName(user.name ?? "");
    setDial(phone?.country.dial ?? DEFAULT_COUNTRY.dial);
    setNational(phone?.national ?? "");
    setSameWhatsapp(!user.whatsapp);
    setWaDial(whatsapp?.country.dial ?? phone?.country.dial ?? DEFAULT_COUNTRY.dial);
    setWaNational(whatsapp?.national ?? "");
  }, [user]);

  // A number must be a real mobile for its country (decision 2026-12-05). One
  // saved before that check is flagged but doesn't stop other changes saving.
  const mobile = toE164(dial, national);
  const whatsappNumber = sameWhatsapp ? "" : toE164(waDial, waNational);
  const looksWrong = (value: string) => value !== "" && !isValidMobile(value);
  const isNew = (value: string) =>
    value !== (user?.phone ?? "") && value !== (user?.whatsapp ?? "");
  const mobileWrong = looksWrong(mobile);
  const whatsappWrong = looksWrong(whatsappNumber);
  const blocked = (mobileWrong && isNew(mobile)) || (whatsappWrong && isNew(whatsappNumber));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blocked) return;
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        phone: mobile,
        whatsapp: whatsappNumber,
        ...(canSetPassword && password ? { password } : {}),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="display-name">{t("Display name")}</Label>
        <Input id="display-name" value={name} onChange={(event) => setName(event.target.value)} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="contact-email">{t("Contact email")}</Label>
        <Input id="contact-email" value={user?.email ?? ""} disabled />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="profile-mobile">{t("Mobile number")}</Label>
        <div className="flex gap-2">
          <CountryCodeSelect value={dial} onChange={setDial} />
          <Input
            id="profile-mobile"
            inputMode="tel"
            placeholder="712 345 678"
            value={national}
            aria-invalid={mobileWrong || undefined}
            aria-describedby="profile-mobile-note"
            onChange={(event) => setNational(event.target.value)}
          />
        </div>
        {mobileWrong ? (
          <p id="profile-mobile-note" className="text-xs text-destructive">
            {t("This number doesn't look right. Check the country code and the number of digits.")}
          </p>
        ) : (
          <p id="profile-mobile-note" className="text-xs text-muted-foreground">
            {t("Include the country code — it is selected for you and saved with the number.")}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="whatsapp-same">{t("WhatsApp is the same as mobile")}</Label>
          <Switch id="whatsapp-same" checked={sameWhatsapp} onCheckedChange={setSameWhatsapp} />
        </div>
        {!sameWhatsapp && (
          <div className="flex gap-2">
            <CountryCodeSelect value={waDial} onChange={setWaDial} />
            <Input
              aria-label={t("WhatsApp number")}
              inputMode="tel"
              placeholder="712 345 678"
              value={waNational}
              aria-invalid={whatsappWrong || undefined}
              onChange={(event) => setWaNational(event.target.value)}
            />
          </div>
        )}
        {whatsappWrong ? (
          <p className="text-xs text-destructive">
            {t("This number doesn't look right. Check the country code and the number of digits.")}
          </p>
        ) : null}
      </div>

      {canSetPassword && (
        <div className="space-y-1.5">
          <Label htmlFor="profile-password">{t("Set password")}</Label>
          <Input
            id="profile-password"
            type="password"
            placeholder={t("At least 8 characters")}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("Choose a password — this is your first time signing in.")}
          </p>
        </div>
      )}

      <div className="pt-1">
        <Button
          type="submit"
          className="w-full rounded-full sm:w-auto"
          disabled={saving || blocked}
        >
          <Save className="h-4 w-4" />
          {t(saving ? "Saving…" : "Save changes")}
        </Button>
      </div>
    </form>
  );
};
