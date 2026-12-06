"use client";

import { Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import AuthLayout from "@/components/AuthLayout";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

const ForgotPasswordForm = () => {
  const t = useT();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "forgot-password", email }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Something went wrong. Please try again.");
      }
      setSent(true);
    } catch (err) {
      toast.error(t("Reset request failed"), {
        description: isUserFacingError(err) ? err.message : t("Please try again later."),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={t("Reset your password")}
      subtitle="We'll email you a link to set a new one."
    >
      {!sent ? (
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="fp-email">
              <T>{"Email"}</T>
            </Label>
            <Input
              id="fp-email"
              type="email"
              placeholder={t("you@example.com")}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full rounded-full" disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{" "}
            <T>{"Send reset link"}</T>
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            <T>{"Remembered it?"}</T>{" "}
            <Link href="/auth" className="font-medium text-primary hover:underline">
              <T>{"Sign in"}</T>
            </Link>
          </p>
        </form>
      ) : (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <MailCheck className="h-6 w-6 text-primary" />
          </span>
          <p className="text-sm text-muted-foreground">
            <T>{"If an account exists for"}</T> <strong className="text-foreground">{email}</strong>
            <T>{", a password reset link is on its way. Check your inbox (and spam)."}</T>
          </p>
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

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
