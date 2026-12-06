"use client";

import { CheckCircle2, Loader2, Mail, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import AuthLayout from "@/components/AuthLayout";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

type VerifyState =
  | { status: "checking" }
  | { status: "success"; redirectTo: string }
  | { status: "error"; message: string };

type VerifyResult = { ok: boolean; data: { error?: string; redirectTo?: string } };

/**
 * A verification link works once: the first request uses the token up. If the
 * page runs its effect twice (React does this in development; a double-click or
 * re-mount can do it in production), a second request would fail and overwrite
 * the success. Every run for the same token therefore shares one request.
 */
const verifyRequests = new Map<string, Promise<VerifyResult>>();

function verifyOnce(token: string): Promise<VerifyResult> {
  const existing = verifyRequests.get(token);
  if (existing) return existing;
  const request = fetch("/api/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "verify-email", token }),
  })
    .then(async (res) => ({ ok: res.ok, data: await res.json().catch(() => ({})) }))
    .catch((error) => {
      // Network failure: let a later attempt try again.
      verifyRequests.delete(token);
      throw error;
    });
  verifyRequests.set(token, request);
  return request;
}
const VerifyForm = () => {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [state, setState] = useState<VerifyState>({ status: "checking" });
  const [email, setEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [emailSent, setEmailSent] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setState({ status: "error", message: "This verification link is missing a token." });
      return;
    }

    let cancelled = false;
    const verify = async () => {
      try {
        const { ok, data } = await verifyOnce(token);
        if (cancelled) return;
        if (!ok) {
          setState({ status: "error", message: data.error || "Verification failed" });
          return;
        }
        setState({ status: "success", redirectTo: data.redirectTo || "/dashboard" });
      } catch {
        if (!cancelled) {
          setState({ status: "error", message: "Something went wrong. Please try again." });
        }
      }
    };
    void verify();

    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (state.status !== "success") return;
    const timer = setTimeout(() => {
      router.replace(state.redirectTo);
    }, 800);
    return () => clearTimeout(timer);
  }, [state, router]);

  const onResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setResending(true);
    setEmailSent(null);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend-verification", email }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to resend verification email");
      }
      setEmailSent(email);
      toast.success(t("Check your inbox"));
    } catch (err) {
      toast.error(t("Resend failed"), {
        description: isUserFacingError(err) ? err.message : t("Please try again later."),
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout title={t("Verify your email")} subtitle="Confirming your account.">
      {state.status === "checking" && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-8 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">
            <T>{"Verifying your email…"}</T>
          </p>
        </div>
      )}

      {state.status === "success" && (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10">
            <CheckCircle2 className="h-6 w-6 text-emerald-600" />
          </span>
          <div>
            <h2 className="font-display text-xl font-semibold">
              <T>{"Email verified"}</T>
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              <T>
                {"Your account is active and you are now signed in. Redirecting to your dashboard…"}
              </T>
            </p>
          </div>
          <Button asChild className="w-full rounded-full">
            <Link href={state.redirectTo}>
              <T>{"Continue to dashboard"}</T>
            </Link>
          </Button>
        </div>
      )}

      {state.status === "error" && (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
            <XCircle className="h-6 w-6 text-destructive" />
          </span>
          <div>
            <h2 className="font-display text-xl font-semibold">
              <T>{"Verification failed"}</T>
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">{state.message}</p>
          </div>

          <form onSubmit={onResend} className="w-full space-y-3 border-t border-border pt-5">
            <Label htmlFor="resend-email" className="text-left">
              <T>{"Enter your email to resend the verification link"}</T>
            </Label>
            <Input
              id="resend-email"
              type="email"
              placeholder={t("you@example.com")}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Button type="submit" className="w-full rounded-full" disabled={resending}>
              {resending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              <T>{"Resend verification email"}</T>
            </Button>
          </form>

          {emailSent && (
            <p className="text-xs text-muted-foreground">
              <T>{"If"}</T> <strong>{emailSent}</strong>{" "}
              <T>
                {
                  "has an account that isn't confirmed yet, a new link is on its way. Check your inbox."
                }
              </T>
            </p>
          )}

          <Button asChild variant="ghost" className="w-full rounded-full">
            <Link href="/auth">
              <T>{"Back to sign in"}</T>
            </Link>
          </Button>
        </div>
      )}
    </AuthLayout>
  );
};

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      }
    >
      <VerifyForm />
    </Suspense>
  );
}
