"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import AuthLayout from "@/components/AuthLayout";
import { CountryCodeSelect } from "@/components/account/CountryCodeSelect";
import { ComingSoonNotice } from "@/components/auth/ComingSoonNotice";
import { TwoFactorPanel } from "@/components/auth/TwoFactorPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AuthError, EMAIL_NOT_VERIFIED, TwoFactorStep, useAuth } from "@/hooks/use-auth";
import { BRAND } from "@/lib/brand";
import { useT } from "@/lib/i18n/client";
import { isBusinessChoice, isLaunchDial } from "@/lib/launch-countries";
import { DEFAULT_COUNTRY, isCountryDial, isValidMobile, toE164 } from "@/lib/phone";
import { roleRoute } from "@/lib/role-routes";
import { isSignupChoice, SIGNUP_CHOICES } from "@/lib/roles";

const signInSchema = z.object({
  identifier: z.string().trim().min(1, "Enter email or phone").max(320),
  password: z.string().min(6, "At least 6 characters").max(200),
});

const signUpSchema = z.object({
  name: z.string().trim().min(2, "Tell us your name").max(120),
  email: z.string().trim().max(254, "Enter a valid email").email("Enter a valid email"),
  password: z.string().min(8, "At least 8 characters").max(200, "Password is too long"),
  role: z.enum(SIGNUP_CHOICES),
  phone: z.string().min(1, "Enter your mobile number"),
  // No ID number here: it is given later in Settings, Identity & verification,
  // and only to be verified (decision 2026-12-05).
});

/** What each sign-up choice is for, shown under the picker. */
const ROLE_HINTS: Record<(typeof SIGNUP_CHOICES)[number], string> = {
  member: "Find a home to rent or buy, book visits and apply.",
  owner: "Manage your properties, tenants, rent and staff.",
  manager: "Run properties for owners: tenants, rent, staff and owner statements.",
  developer: "Sell new homes: projects, price lists, reservations and payment plans.",
};

const CHOICE_LABELS: Record<(typeof SIGNUP_CHOICES)[number], string> = {
  member: "Member",
  owner: "Owner",
  manager: "Property manager",
  developer: "Developer",
};

type SignInValues = z.infer<typeof signInSchema>;
type SignUpValues = z.infer<typeof signUpSchema>;

const AuthForm = () => {
  const searchParams = useSearchParams();
  const { signIn, signUp, resendVerification } = useAuth();
  const t = useT();

  const invitedEmail = searchParams.get("email") ?? "";
  const invitedRole = searchParams.get("role");
  const isInvited = searchParams.get("invited") === "1" || Boolean(invitedEmail);

  // "?tab=signup" (from the landing page's "Create an account" links) opens sign-up.
  const [tab, setTab] = useState<"signin" | "signup">(
    isInvited || searchParams.get("tab") === "signup" ? "signup" : "signin",
  );
  const [submitting, setSubmitting] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  /** "sent": a link just went out. "not-verified": the account is waiting on an older link. */
  const [pendingNotice, setPendingNotice] = useState<"sent" | "not-verified">("sent");
  // ACC-6: the code step after a right password.
  const [twoFactor, setTwoFactor] = useState<TwoFactorStep | null>(null);
  const [resending, setResending] = useState(false);
  const [dial, setDial] = useState(DEFAULT_COUNTRY.dial);
  // Where the visitor connects from only picks the first dial code shown (decision 2026-12-10).
  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/launch")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { data?: { dial?: string } } | null) => {
        const first = body?.data?.dial;
        if (!cancelled && first && isCountryDial(first)) setDial(first);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const signInForm = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { identifier: "", password: "" },
  });

  const signUpForm = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      name: "",
      email: invitedEmail,
      password: "",
      role: isSignupChoice(invitedRole)
        ? invitedRole
        : invitedRole === "admin"
          ? "owner"
          : "member",
      phone: "",
    },
  });

  const onSignIn = async (values: SignInValues) => {
    setSubmitting(true);
    try {
      const signedInUser = await signIn(values.identifier, values.password);
      // A full load, not a client-side push: the router may still hold a
      // "go to sign-in" redirect it cached for the dashboard while signed out.
      // The button keeps its spinner until the dashboard opens.
      window.location.assign(roleRoute[signedInUser.role]);
    } catch (err) {
      if (err instanceof TwoFactorStep) {
        setTwoFactor(err);
        setSubmitting(false);
        return;
      }
      // Unconfirmed account: show the inbox panel so they can get a new link.
      if (err instanceof AuthError && err.code === EMAIL_NOT_VERIFIED && err.email) {
        setPendingNotice("not-verified");
        setPendingEmail(err.email);
      }
      // Other errors are shown by the hook's toast.
      setSubmitting(false);
    }
  };

  const onSignUp = async (values: SignUpValues) => {
    const phone = toE164(dial, values.phone);
    if (!isValidMobile(phone)) {
      signUpForm.setError("phone", { message: "Enter a valid mobile number" });
      return;
    }
    setSubmitting(true);
    try {
      await signUp(values.name, values.email, values.password, values.role, { phone });
      setPendingNotice("sent");
      setPendingEmail(values.email);
    } catch (err) {
      if (err instanceof AuthError && err.code === EMAIL_NOT_VERIFIED) {
        setPendingNotice("not-verified");
        setPendingEmail(values.email.trim().toLowerCase());
      }
      // Other errors are shown by the hook's toast.
    } finally {
      setSubmitting(false);
    }
  };

  const onResend = async () => {
    if (!pendingEmail) return;
    setResending(true);
    try {
      await resendVerification(pendingEmail);
      setPendingNotice("sent");
    } catch {
      // Error handled by toast in hook
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      title={
        pendingEmail
          ? "Check your inbox"
          : tab === "signin"
            ? "Welcome back"
            : isInvited
              ? "Complete your invitation"
              : "Create your account"
      }
      subtitle={
        pendingEmail
          ? "One more step to get you home."
          : tab === "signin"
            ? t("Sign in to continue to {brand}.", { brand: BRAND.name })
            : isInvited
              ? "You've been invited — finish setting up your account."
              : "Join to find a home, or to manage, run or sell properties."
      }
    >
      {twoFactor ? (
        <div className="rounded-2xl border border-border bg-card p-6">
          <TwoFactorPanel
            step={twoFactor}
            onBack={() => setTwoFactor(null)}
            onDone={(signedIn) => window.location.assign(roleRoute[signedIn.role])}
          />
        </div>
      ) : pendingEmail ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <MailCheck className="h-6 w-6 text-primary" />
          </span>
          {pendingNotice === "not-verified" ? (
            <p className="text-sm text-muted-foreground">
              {t("Your account for")} <strong className="text-foreground">{pendingEmail}</strong>{" "}
              {t(
                "isn't confirmed yet. Send yourself a new verification link, then open it to finish. Links expire after 24 hours.",
              )}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("We sent an email to")} <strong className="text-foreground">{pendingEmail}</strong>{" "}
              {t(
                "with the next step. Open it to finish — and check your spam folder if you can't find it.",
              )}
            </p>
          )}
          <Button
            variant={pendingNotice === "not-verified" ? "default" : "outline"}
            className="w-full rounded-full"
            disabled={resending}
            onClick={onResend}
          >
            {resending && <Loader2 className="h-4 w-4 animate-spin" />}{" "}
            {t(
              pendingNotice === "not-verified"
                ? "Send a new verification link"
                : "Resend verification email",
            )}
          </Button>
          <Button
            variant="ghost"
            className="w-full rounded-full"
            onClick={() => {
              setPendingEmail(null);
            }}
          >
            {t("Back to sign in")}
          </Button>
        </div>
      ) : (
        <Tabs value={tab} onValueChange={(v) => setTab(v as "signin" | "signup")} className="mt-8">
          <TabsList className="grid w-full grid-cols-2 rounded-full bg-muted p-1">
            <TabsTrigger value="signin" className="rounded-full">
              {t("Sign in")}
            </TabsTrigger>
            <TabsTrigger value="signup" className="rounded-full">
              {t("Create account")}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="signin" className="mt-6">
            <form onSubmit={signInForm.handleSubmit(onSignIn)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="si-email">{t("Email or phone")}</Label>
                <Input
                  id="si-email"
                  type="text"
                  placeholder={t("you@example.com or +254712345678")}
                  {...signInForm.register("identifier")}
                />
                {signInForm.formState.errors.identifier && (
                  <p className="text-xs text-destructive">
                    {t(signInForm.formState.errors.identifier.message ?? "")}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="si-pw">{t("Password")}</Label>
                  <Link
                    href="/auth/forgot-password"
                    className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                  >
                    {t("Forgot password?")}
                  </Link>
                </div>
                <Input
                  id="si-pw"
                  type="password"
                  placeholder="••••••••"
                  {...signInForm.register("password")}
                />
                {signInForm.formState.errors.password && (
                  <p className="text-xs text-destructive">
                    {t(signInForm.formState.errors.password.message ?? "")}
                  </p>
                )}
              </div>
              <Button type="submit" className="w-full rounded-full" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {t("Sign in")}
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="signup" className="mt-6">
            <form onSubmit={signUpForm.handleSubmit(onSignUp)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="su-name">{t("Full name")}</Label>
                <Input id="su-name" placeholder="Amina Otieno" {...signUpForm.register("name")} />
                {signUpForm.formState.errors.name && (
                  <p className="text-xs text-destructive">
                    {t(signUpForm.formState.errors.name.message ?? "")}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="su-email">{t("Email")}</Label>
                <Input
                  id="su-email"
                  type="email"
                  placeholder="you@example.com"
                  readOnly={isInvited}
                  className={isInvited ? "opacity-70" : undefined}
                  {...signUpForm.register("email")}
                />
                {isInvited && (
                  <p className="text-xs text-muted-foreground">
                    This invitation is linked to your email address.
                  </p>
                )}
                {signUpForm.formState.errors.email && (
                  <p className="text-xs text-destructive">
                    {t(signUpForm.formState.errors.email.message ?? "")}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="su-pw">{t("Password")}</Label>
                <Input
                  id="su-pw"
                  type="password"
                  placeholder={t("At least 8 characters")}
                  {...signUpForm.register("password")}
                />
                {signUpForm.formState.errors.password && (
                  <p className="text-xs text-destructive">
                    {t(signUpForm.formState.errors.password.message ?? "")}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="su-phone">{t("Mobile number")}</Label>
                <div className="flex gap-2">
                  <CountryCodeSelect value={dial} onChange={setDial} />
                  <Input
                    id="su-phone"
                    type="tel"
                    inputMode="tel"
                    placeholder="712 345 678"
                    className="flex-1"
                    {...signUpForm.register("phone")}
                  />
                </div>
                {signUpForm.formState.errors.phone && (
                  <p className="text-xs text-destructive">
                    {t(signUpForm.formState.errors.phone.message ?? "")}
                  </p>
                )}
              </div>
              {/* An invited account keeps the role it was invited with. Tenants,
                  custodians and caretakers join only by invitation. */}
              {!isInvited && (
                <div className="space-y-2">
                  <Label>{t("I am a")}</Label>
                  <Select
                    value={signUpForm.watch("role")}
                    onValueChange={(v) => signUpForm.setValue("role", v as SignUpValues["role"])}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("Select a role")} />
                    </SelectTrigger>
                    <SelectContent>
                      {SIGNUP_CHOICES.map((choice) => (
                        <SelectItem key={choice} value={choice}>
                          {t(CHOICE_LABELS[choice])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {t(ROLE_HINTS[signUpForm.watch("role")])}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("Tenants, custodians and caretakers join when an owner invites them.")}
                  </p>
                </div>
              )}
              {isBusinessChoice(signUpForm.watch("role")) && !isLaunchDial(dial) ? (
                <ComingSoonNotice
                  choice={signUpForm.watch("role") as "owner" | "manager" | "developer"}
                  dial={dial}
                  email={signUpForm.watch("email")}
                  onUseMember={isInvited ? undefined : () => signUpForm.setValue("role", "member")}
                />
              ) : (
                <Button type="submit" className="w-full rounded-full" disabled={submitting}>
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{" "}
                  {t(isInvited ? "Complete sign up" : "Create account")}
                </Button>
              )}
            </form>
          </TabsContent>
        </Tabs>
      )}
    </AuthLayout>
  );
};

export default function Auth() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      }
    >
      <AuthForm />
    </Suspense>
  );
}
