"use client";

import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type AuthUser, type TwoFactorStep, useAuth } from "@/hooks/use-auth";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

/**
 * The second sign-in step (client decision ACC-6): the code from the
 * authenticator app, or a recovery code. For an account that must have it and
 * has not set it up (a role in `TWO_FACTOR_REQUIRED_ROLES`), scanning the QR code first; the
 * recovery codes are then shown once.
 */
export function TwoFactorPanel({
  step,
  onDone,
  onBack,
}: {
  step: TwoFactorStep;
  onDone: (user: AuthUser) => void;
  onBack: () => void;
}) {
  const t = useT();
  const { completeTwoFactor } = useAuth();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ user: AuthUser; codes: string[] } | null>(null);

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await completeTwoFactor(step.step, step.challenge, code.trim());
      if (result.recoveryCodes?.length)
        setSaved({ user: result.user, codes: result.recoveryCodes });
      else onDone(result.user);
    } catch (err) {
      setError(isUserFacingError(err) ? err.message : "That code is not right");
      setBusy(false);
    }
  };

  if (saved) {
    return (
      <div className="space-y-4">
        <h2 className="font-display text-xl font-semibold">
          <T>{"Save your recovery codes"}</T>
        </h2>
        <p className="text-sm text-muted-foreground">
          <T>
            {
              "Each one signs you in once if you lose your phone. Keep them somewhere safe; they are not shown again."
            }
          </T>
        </p>
        <ul className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/40 p-3 font-mono text-sm">
          {saved.codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Button className="w-full rounded-full" onClick={() => onDone(saved.user)}>
          <T>{"I have saved them"}</T>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
        <h2 className="font-display text-xl font-semibold">
          <T>{step.step === "setup" ? "Set up two-step sign-in" : "Two-step sign-in"}</T>
        </h2>
      </div>
      {step.step === "setup" && step.setup ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            <T>
              {
                "Your account needs it. Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator or similar), then enter the code it shows."
              }
            </T>
          </p>
          {/* biome-ignore lint/performance/noImgElement: a QR code drawn on the server, shown once */}
          <img
            src={`data:image/svg+xml;utf8,${encodeURIComponent(step.setup.qr)}`}
            alt={t("QR code for your authenticator app")}
            width={200}
            height={200}
            className="mx-auto rounded-lg bg-white p-2"
          />
          <p className="break-all text-center text-xs text-muted-foreground">
            {t("Or type this key: {key}", { key: step.setup.secret })}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          <T>
            {"Enter the 6-digit code from your authenticator app, or one of your recovery codes."}
          </T>
        </p>
      )}
      <div className="space-y-1">
        <Label htmlFor="tf-code">{t("Code")}</Label>
        <Input
          id="tf-code"
          inputMode={step.step === "setup" ? "numeric" : "text"}
          autoComplete="one-time-code"
          maxLength={20}
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && code.trim().length >= 6 && !busy) void submit();
          }}
        />
        {error ? <p className="text-xs text-destructive">{t(error)}</p> : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="rounded-full" disabled={busy} onClick={onBack}>
          <T>{"Back"}</T>
        </Button>
        <Button
          className="rounded-full"
          disabled={busy || code.trim().length < 6}
          onClick={() => void submit()}
        >
          <T>{"Continue"}</T>
        </Button>
      </div>
    </div>
  );
}
