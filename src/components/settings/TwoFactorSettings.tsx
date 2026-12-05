"use client";

import { ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { SettingsCard } from "@/components/settings/SettingsShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface Status {
  enabled: boolean;
  required: boolean;
  recoveryCodesLeft: number;
}

/**
 * Settings → Sign-in & security → Two-step sign-in (client decision ACC-6):
 * a code from an authenticator app after the password. Optional for everyone
 * (a role in `TWO_FACTOR_REQUIRED_ROLES` would have to keep it on; none does).
 */
export function TwoFactorSettings() {
  const t = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [mode, setMode] = useState<"" | "disable" | "codes">("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/auth/two-factor", { cache: "no-store" }).catch(() => null);
    const json = res?.ok ? await res.json().catch(() => ({})) : {};
    setStatus(json.data ?? { enabled: false, required: false, recoveryCodesLeft: 0 });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await fetch("/api/auth/two-factor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save");
      return json.data ?? {};
    } catch (err) {
      toast.error(t(isUserFacingError(err) ? err.message : "Could not save"));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setSetup(null);
    setMode("");
    setCode("");
    setPassword("");
  };

  if (!status) return null;

  const codeField = (
    <div className="space-y-1.5">
      <Label htmlFor="tf-settings-code">{t("Code from your authenticator app")}</Label>
      <Input
        id="tf-settings-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={20}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
    </div>
  );

  return (
    <SettingsCard
      title={t("Two-step sign-in")}
      description="After your password, a code from an authenticator app on your phone."
    >
      <div className="space-y-4">
        <p className="flex items-center gap-2 text-sm">
          <ShieldCheck
            className={`h-4 w-4 ${status.enabled ? "text-success" : "text-muted-foreground"}`}
            aria-hidden="true"
          />
          <T>{status.enabled ? "On" : "Off"}</T>
          {status.required ? (
            <span className="text-muted-foreground">
              · <T>{"Required for your account"}</T>
            </span>
          ) : null}
          {status.enabled ? (
            <span className="text-muted-foreground">
              · {t("{n} recovery codes left", { n: String(status.recoveryCodesLeft) })}
            </span>
          ) : null}
        </p>

        {codes.length > 0 && (
          <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3">
            <p className="text-sm font-medium">
              <T>{"Your recovery codes (shown once)"}</T>
            </p>
            <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => setCodes([])}
            >
              <T>{"I have saved them"}</T>
            </Button>
          </div>
        )}

        {!status.enabled && !setup && (
          <Button
            className="rounded-full"
            disabled={busy}
            onClick={async () => {
              const data = await post({ action: "start" });
              if (data?.secret) setSetup(data);
            }}
          >
            <T>{"Turn on"}</T>
          </Button>
        )}

        {setup && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              <T>{"Scan this with an authenticator app, then enter the code it shows."}</T>
            </p>
            {/* biome-ignore lint/performance/noImgElement: a QR code drawn on the server, shown once */}
            <img
              src={`data:image/svg+xml;utf8,${encodeURIComponent(setup.qr)}`}
              alt={t("QR code for your authenticator app")}
              width={180}
              height={180}
              className="rounded-lg bg-white p-2"
            />
            <p className="break-all text-xs text-muted-foreground">
              {t("Or type this key: {key}", { key: setup.secret })}
            </p>
            {codeField}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="rounded-full" onClick={reset}>
                <T>{"Cancel"}</T>
              </Button>
              <Button
                className="rounded-full"
                disabled={busy || code.trim().length < 6}
                onClick={async () => {
                  const data = await post({ action: "enable", code: code.trim() });
                  if (data?.recoveryCodes) {
                    setCodes(data.recoveryCodes);
                    toast.success(t("Two-step sign-in is on"));
                    reset();
                    await load();
                  }
                }}
              >
                <T>{"Turn on"}</T>
              </Button>
            </div>
          </div>
        )}

        {status.enabled && mode === "" && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="rounded-full" onClick={() => setMode("codes")}>
              <T>{"New recovery codes"}</T>
            </Button>
            {!status.required && (
              <Button
                variant="outline"
                className="rounded-full text-destructive hover:text-destructive"
                onClick={() => setMode("disable")}
              >
                <T>{"Turn off"}</T>
              </Button>
            )}
          </div>
        )}

        {status.enabled && mode !== "" && (
          <div className="space-y-3">
            {mode === "disable" && (
              <div className="space-y-1.5">
                <Label htmlFor="tf-password">{t("Current password")}</Label>
                <Input
                  id="tf-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            )}
            {codeField}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="rounded-full" onClick={reset}>
                <T>{"Cancel"}</T>
              </Button>
              <Button
                className="rounded-full"
                disabled={busy || code.trim().length < 6 || (mode === "disable" && !password)}
                onClick={async () => {
                  const data =
                    mode === "disable"
                      ? await post({
                          action: "disable",
                          code: code.trim(),
                          currentPassword: password,
                        })
                      : await post({ action: "new-recovery-codes", code: code.trim() });
                  if (!data) return;
                  if (data.recoveryCodes) setCodes(data.recoveryCodes);
                  toast.success(
                    t(mode === "disable" ? "Two-step sign-in is off" : "New recovery codes made"),
                  );
                  reset();
                  await load();
                }}
              >
                <T>{mode === "disable" ? "Turn off" : "Make new codes"}</T>
              </Button>
            </div>
          </div>
        )}
      </div>
    </SettingsCard>
  );
}
