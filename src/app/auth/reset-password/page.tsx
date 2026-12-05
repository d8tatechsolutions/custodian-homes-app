"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import AuthLayout from "@/components/AuthLayout";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

const ResetPasswordForm = () => {
  const t = useT();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError("This reset link is missing a token. Please request a new one.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset-password", token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Something went wrong. Please try again.");
      }
      setDone(true);
    } catch (err) {
      setError(isUserFacingError(err) ? err.message : "Something went wrong. Please try again.");
      toast.error(t("Reset failed"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!token) {
    return (
      <AuthLayout title={t("Reset your password")} subtitle="Set a new password.">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
            <XCircle className="h-6 w-6 text-destructive" />
          </span>
          <p className="text-sm text-muted-foreground">
            <T>{"This reset link is missing a token. It may be expired or invalid."}</T>
          </p>
          <Button asChild className="w-full rounded-full">
            <Link href="/auth/forgot-password">
              <T>{"Request a new link"}</T>
            </Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t("Reset your password")} subtitle="Choose a new password for your account.">
      {!done ? (
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="rp-pw">
              <T>{"New password"}</T>
            </Label>
            <Input
              id="rp-pw"
              type="password"
              placeholder={t("At least 8 characters")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rp-confirm">
              <T>{"Confirm password"}</T>
            </Label>
            <Input
              id="rp-confirm"
              type="password"
              placeholder={t("Repeat your new password")}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <Button type="submit" className="w-full rounded-full" disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{" "}
            <T>{"Update password"}</T>
          </Button>
        </form>
      ) : (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10">
            <CheckCircle2 className="h-6 w-6 text-emerald-600" />
          </span>
          <div>
            <h2 className="font-display text-xl font-semibold">
              <T>{"Password updated"}</T>
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              <T>{"You can now sign in with your new password."}</T>
            </p>
          </div>
          <Button asChild className="w-full rounded-full">
            <Link href="/auth">
              <T>{"Sign in"}</T>
            </Link>
          </Button>
        </div>
      )}
    </AuthLayout>
  );
};

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
