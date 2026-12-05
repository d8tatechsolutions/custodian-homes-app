"use client";

import { KeyRound, LogOut, MonitorSmartphone } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AccountDetailsForm } from "@/components/account/AccountDetailsForm";
import { T } from "@/components/i18n/T";
import { PaymentMethodsSettings } from "@/components/settings/PaymentMethodsSettings";
import { SettingsCard } from "@/components/settings/SettingsShell";
import type { SettingsRole } from "@/components/settings/settings-config";
import { TwoFactorSettings } from "@/components/settings/TwoFactorSettings";
import { MyTeamCard } from "@/components/team/MyTeamCard";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/use-auth";
import { useSettings } from "@/hooks/use-settings";
import { translate } from "@/lib/i18n";
import { setLanguage, useT } from "@/lib/i18n/client";
import { isInAppPath } from "@/lib/in-app-path";
import { ROLE_ALERT_COPY } from "@/lib/notification-preferences";
import { isProfileComplete } from "@/lib/profile-completion";
import { isUserFacingError } from "@/lib/public-error";
import { roleLabel } from "@/lib/role-labels";
import type { UserSettings } from "@/lib/schemas";

export function ProfileSection() {
  const { user, updateProfile } = useAuth();
  const router = useRouter();
  const next = useSearchParams().get("next");
  const t = useT();

  const save: typeof updateProfile = async (patch) => {
    const ok = await updateProfile(patch);
    // Sign-in sends people with missing details here; once complete, go on.
    if (ok && next && isInAppPath(next) && isProfileComplete({ ...user, ...patch })) {
      router.push(next);
    }
    return ok;
  };

  return (
    <SettingsCard>
      <div className="mb-6 flex items-center gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 font-display text-xl font-semibold text-primary">
          {(user?.name ?? "?").slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="truncate font-display text-lg font-semibold">{user?.name}</p>
          <p className="truncate text-sm text-muted-foreground">{user?.email || user?.phone}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t("User code")}{" "}
            <span className="font-mono text-foreground">{user?.userCode || "—"}</span>
          </p>
          <span className="mt-1 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            {t(roleLabel(user?.role, user?.staffTitle))}
          </span>
        </div>
      </div>
      <AccountDetailsForm
        user={user}
        onSave={save}
        canSetPassword={Boolean(user?.canSetPassword)}
      />
    </SettingsCard>
  );
}

async function securityRequest(body: Record<string, string>): Promise<string> {
  const res = await fetch("/api/auth/security", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!res.ok) throw new Error(json.error || "Please try again.");
  return json.message ?? "Done";
}

export function SecuritySection() {
  const { signOut } = useAuth();
  const t = useT();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (next.length < 8) return setError(t("Your new password needs at least 8 characters."));
    if (next !== confirm) return setError(t("The two new passwords don't match."));
    setSaving(true);
    try {
      toast.success(
        t(
          await securityRequest({
            action: "change-password",
            currentPassword: current,
            newPassword: next,
          }),
        ),
      );
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (cause) {
      setError(t(isUserFacingError(cause) ? cause.message : "Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const signOutOthers = async () => {
    try {
      toast.success(t(await securityRequest({ action: "sign-out-other-devices" })));
    } catch (cause) {
      toast.error(t(isUserFacingError(cause) ? cause.message : "Please try again."));
    }
  };

  return (
    <>
      <SettingsCard
        title={t("Change password")}
        description="Other devices are signed out when your password changes."
      >
        <form onSubmit={changePassword} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="current-password">{t("Current password")}</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              required
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-password">{t("New password")}</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                placeholder={t("At least 8 characters")}
                value={next}
                onChange={(e) => setNext(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">{t("Repeat new password")}</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button type="submit" className="rounded-full" disabled={saving}>
              <KeyRound className="h-4 w-4" />
              {t(saving ? "Saving…" : "Change password")}
            </Button>
            <Link
              href="/auth/forgot-password"
              className="text-center text-sm text-muted-foreground hover:text-foreground sm:text-left"
            >
              {t("Forgot it? Reset by email")}
            </Link>
          </div>
        </form>
      </SettingsCard>

      <TwoFactorSettings />

      <SettingsCard
        title={t("Devices")}
        description="Lost a phone, or signed in on a shared computer? End every other session."
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="rounded-full">
                <MonitorSmartphone className="h-4 w-4" /> {t("Sign out other devices")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("Sign out every other device?")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t(
                    "You stay signed in here. Everywhere else, the next page you open asks you to sign in again.",
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                <AlertDialogAction onClick={() => void signOutOthers()}>
                  {t("Sign them out")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button
            variant="outline"
            className="rounded-full text-destructive hover:text-destructive"
            onClick={() => void signOut()}
          >
            <LogOut className="h-4 w-4" /> {t("Sign out")}
          </Button>
        </div>
      </SettingsCard>
    </>
  );
}

function PreferenceRow({
  id,
  label,
  description,
  checked,
  disabled,
  note,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  note?: string;
  onChange: (value: boolean) => void;
}) {
  const t = useT();
  return (
    <div className="flex items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm font-medium">
          {t(label)}
        </Label>
        <p className="text-sm text-muted-foreground">{t(description)}</p>
        {note && <p className="mt-1 text-xs font-medium text-warning">{t(note)}</p>}
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

export function NotificationsSection({ role }: { role: SettingsRole }) {
  const { settings, update, smsAvailable, loading } = useSettings();
  const roleAlert = ROLE_ALERT_COPY[role];
  const t = useT();

  const set = async (patch: Partial<UserSettings>) => {
    if (await update(patch)) toast.success(t("Saved"));
    else toast.error(t("Could not save. Please try again."));
  };

  return (
    <SettingsCard description="You always see notifications inside the app. These choose what also reaches you outside it.">
      <div className="divide-y divide-border">
        <PreferenceRow
          id="pref-email"
          label="Email notifications"
          description="Rent, requests, tasks and messages about your account, by email."
          checked={settings.emailNotifications}
          disabled={loading}
          onChange={(v) => void set({ emailNotifications: v })}
        />
        {roleAlert && (
          <PreferenceRow
            id="pref-role"
            label={roleAlert.label}
            description={roleAlert.description}
            checked={settings.moderationReminders}
            disabled={loading || !settings.emailNotifications}
            note={settings.emailNotifications ? undefined : "Turn on email notifications first."}
            onChange={(v) => void set({ moderationReminders: v })}
          />
        )}
        <PreferenceRow
          id="pref-sms"
          label="SMS"
          description="Texts for urgent things only: payments received, rent overdue, tasks assigned to you, move-ins approved."
          checked={smsAvailable && settings.smsNotifications}
          disabled={loading || !smsAvailable}
          note={
            smsAvailable ? undefined : "SMS isn't set up yet. You'll be able to turn this on soon."
          }
          onChange={(v) => void set({ smsNotifications: v })}
        />
        <PreferenceRow
          id="pref-marketing"
          label="Marketing emails"
          description="A Monday email of newly listed homes, and occasional news. Unsubscribe from any of them in one click."
          checked={settings.marketingEmails}
          disabled={loading}
          onChange={(v) => void set({ marketingEmails: v })}
        />
      </div>
    </SettingsCard>
  );
}

export function LanguageSection() {
  const { settings, update, loading } = useSettings();
  const router = useRouter();
  const t = useT();
  const choose = async (language: UserSettings["language"]) => {
    if (await update({ language })) {
      setLanguage(language);
      router.refresh();
      toast.success(translate(language, "Language changed"));
    } else {
      toast.error(t("Could not save. Please try again."));
    }
  };
  const options: { value: UserSettings["language"]; label: string; hint: string }[] = [
    { value: "en", label: "English", hint: "English" },
    { value: "sw", label: "Kiswahili", hint: "Swahili" },
    { value: "so", label: "Af-Soomaali", hint: "Somali" },
  ];
  return (
    <SettingsCard description="The language of the app and of the emails we send you.">
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-3">
        <legend className="sr-only">{t("Language")}</legend>
        {options.map((o) => {
          const active = settings.language === o.value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={active}
              disabled={loading}
              onClick={() => void choose(o.value)}
              className={`rounded-2xl border p-4 text-left transition-colors ${
                active ? "border-primary bg-primary/5" : "border-border hover:bg-muted/60"
              }`}
            >
              <span className="block font-medium">
                <T>{o.label ?? ""}</T>
              </span>
              <span className="block text-sm text-muted-foreground">{o.hint}</span>
            </button>
          );
        })}
      </fieldset>
    </SettingsCard>
  );
}

export function PaymentsSection() {
  return <PaymentMethodsSettings />;
}

export function TeamSection() {
  return <MyTeamCard />;
}
