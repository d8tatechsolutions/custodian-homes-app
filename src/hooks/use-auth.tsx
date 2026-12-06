"use client";

import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { isInstalledApp } from "@/lib/device";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import type { Role, SignupChoice } from "@/lib/roles";
import { APP_MODE_HEADER } from "@/lib/session-constants";

export type { Role };

export interface AuthUser {
  id: string;
  email?: string;
  name?: string;
  role: Role;
  privileges?: string[];
  /** "agent" for a caretaker the owner marked as their managing agent. */
  staffTitle?: string;
  /** Owner accounts: "owner", "manager" or "developer". */
  accountType?: string;
  managedByOwnerId?: string;
  /** Mobile number in E.164 form, e.g. "+254712345678". */
  phone?: string;
  /** WhatsApp number in E.164 form; empty means "same as phone". */
  whatsapp?: string;
  /** Non-secret account identifier (`CXXXXXX`); shown as plain text, never masked. */
  userCode?: string;
  /** Saved language ("en" | "sw" | "so"), applied to this browser on sign-in. */
  language?: string;
  /** Invited account that just opened its email link: may choose a first password. */
  canSetPassword?: boolean;
}

/** Sign-in/sign-up failure with the server's machine-readable code, when it sent one. */
export class AuthError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    /** For EMAIL_NOT_VERIFIED: the address the new verification link goes to. */
    readonly email?: string,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

/** The account exists but its email was never confirmed. */
export const EMAIL_NOT_VERIFIED = "EMAIL_NOT_VERIFIED";

/**
 * ACC-6: the password was right; the authenticator code comes next ("verify"),
 * or, for an account that must have it, setting it up ("setup").
 */
export class TwoFactorStep extends Error {
  constructor(
    readonly step: "verify" | "setup",
    readonly challenge: string,
    readonly setup?: { secret: string; qr: string },
  ) {
    super("Two-step sign-in");
    this.name = "TwoFactorStep";
  }
}

function isNotVerified(err: unknown): boolean {
  return err instanceof AuthError && err.code === EMAIL_NOT_VERIFIED;
}

export interface ProfilePatch {
  name?: string;
  phone?: string;
  whatsapp?: string;
  password?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  refreshFailed: boolean;
  signIn: (identifier: string, password: string) => Promise<AuthUser>;
  /** ACC-6: finish a sign-in with the authenticator code. */
  completeTwoFactor: (
    step: "verify" | "setup",
    challenge: string,
    code: string,
  ) => Promise<{ user: AuthUser; recoveryCodes?: string[] }>;
  signUp: (
    name: string,
    email: string,
    password: string,
    role: SignupChoice,
    details: { phone: string },
  ) => Promise<void>;
  resendVerification: (email: string) => Promise<void>;
  updateProfile: (patch: ProfilePatch) => Promise<boolean>;
  signOut: () => Promise<void>;
  /** Ask the server again who is signed in (after a connection problem). */
  retrySession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/** Waits between retries when the session check hits a server or network error. */
const RETRY_DELAYS_MS = [1_000, 3_000];
/** Re-check the session when a tab or the app comes back after this long. */
const RECHECK_AFTER_MS = 60 * 60 * 1000;
/** After an answer given without the database, check again this soon. */
const DEGRADED_RECHECK_MS = 30_000;

/** The installed app asks for its longer session lifetime. */
function appModeHeaders(): Record<string, string> {
  return isInstalledApp() ? { [APP_MODE_HEADER]: "standalone" } : {};
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const t = useT();
  // The session check below is memoised and runs on mount; it reads the
  // translator through a ref so a language change never re-runs it.
  const tRef = useRef(t);
  tRef.current = t;

  // Tracks whether this provider instance has ever held an authenticated
  // session. A 401 from /api/auth/me only signals an *expired* session when
  // the visitor was actually signed in during this page lifecycle; a stale
  // cookie left over from a previous visit (or an anonymous visitor) must not
  // surface a misleading "Session expired" toast on the login/auth pages.
  const hadSessionRef = useRef(false);

  // Bumped on every sign-in and sign-out. A /me answer requested before the
  // latest bump is stale: on a slow connection the page-load check could come
  // back "nobody" after the visitor had already signed in, wipe the new
  // session, and send them back to the sign-in page.
  const sessionEpochRef = useRef(0);

  const lastCheckRef = useRef(0);
  const degradedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshRef = useRef<() => Promise<void>>(async () => {});

  const refresh = useCallback(async () => {
    const epoch = sessionEpochRef.current;
    const isStale = () => epoch !== sessionEpochRef.current;
    try {
      // A 503 or a dropped connection says nothing about the session; only the
      // server's 401 ends it. Try a few times before giving up for now.
      let res: Response | null = null;
      for (let attempt = 0; attempt < RETRY_DELAYS_MS.length + 1; attempt += 1) {
        try {
          res = await fetch("/api/auth/me", { cache: "no-store", headers: appModeHeaders() });
          if (res.ok || res.status === 401 || res.status === 403) break;
        } catch {
          res = null;
        }
        if (isStale()) return;
        const wait = RETRY_DELAYS_MS[attempt];
        if (wait === undefined) break;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
      if (isStale()) return;
      lastCheckRef.current = Date.now();
      if (res?.ok) {
        const data = await res.json();
        if (isStale()) return;
        // `user: null` means the visitor is anonymous — a normal state on the
        // login page and right after signing out, not an expired session.
        const nextUser = (data.user ?? null) as AuthUser | null;
        if (data.degraded && nextUser) {
          // The server could not reach the database and answered from the
          // session itself: keep any fuller details we already have, and
          // quietly check again shortly.
          setUser((current) => (current && current.id === nextUser.id ? current : nextUser));
          if (degradedTimerRef.current) clearTimeout(degradedTimerRef.current);
          degradedTimerRef.current = setTimeout(
            () => void refreshRef.current(),
            DEGRADED_RECHECK_MS,
          );
        } else {
          setUser(nextUser);
        }
        if (nextUser) hadSessionRef.current = true;
        setRefreshFailed(false);
        return;
      }
      if (res && (res.status === 401 || res.status === 403)) {
        setUser(null);
        setRefreshFailed(false);
        if (
          res.status === 401 &&
          hadSessionRef.current &&
          typeof window !== "undefined" &&
          window.location.pathname.startsWith("/dashboard")
        ) {
          toast.error(tRef.current("Session expired"), {
            description: tRef.current("Please sign in again."),
          });
        }
        return;
      }
      // Server or network trouble: keep whoever is signed in, flag the problem.
      setRefreshFailed(true);
    } finally {
      if (!isStale()) setLoading(false);
    }
  }, []);

  refreshRef.current = refresh;

  useEffect(() => {
    refresh();
    return () => {
      if (degradedTimerRef.current) clearTimeout(degradedTimerRef.current);
    };
  }, [refresh]);

  // Coming back to a tab or the app after a while: confirm (and renew) the session.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheckRef.current < RECHECK_AFTER_MS) return;
      void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  // One request at a time per action: repeat taps while one is running share
  // its result (one request, one message), so a triple tap signs out once.
  const inFlightRef = useRef(new Map<string, Promise<unknown>>());
  const once = <T,>(key: string, run: () => Promise<T>): Promise<T> => {
    const running = inFlightRef.current.get(key) as Promise<T> | undefined;
    if (running) return running;
    const next = run().finally(() => inFlightRef.current.delete(key));
    inFlightRef.current.set(key, next);
    return next;
  };

  const signIn = (identifier: string, password: string): Promise<AuthUser> =>
    once("signin", () => signInNow(identifier, password));

  const signInNow = async (identifier: string, password: string): Promise<AuthUser> => {
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...appModeHeaders() },
        body: JSON.stringify({ action: "signin", identifier, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new AuthError(data.error || "Sign in failed", data.code, data.email);
      }
      const data = await res.json();
      if (data.twoFactorRequired) throw new TwoFactorStep("verify", data.challenge);
      if (data.twoFactorSetupRequired) {
        throw new TwoFactorStep("setup", data.challenge, { secret: data.secret, qr: data.qr });
      }
      const signedInUser = data.user as AuthUser;
      sessionEpochRef.current += 1;
      setUser(signedInUser);
      setRefreshFailed(false);
      setLoading(false);
      hadSessionRef.current = true;
      toast.success(t("Welcome back!"));
      return signedInUser;
    } catch (err) {
      // The page shows the "check your inbox" panel for unconfirmed accounts,
      // and the code step for two-step sign-in.
      if (!isNotVerified(err) && !(err instanceof TwoFactorStep)) {
        const message = isUserFacingError(err) ? t(err.message) : t("Sign in failed");
        toast.error(t("Sign in failed"), { description: message });
      }
      throw err;
    }
  };

  const completeTwoFactor = async (
    step: "verify" | "setup",
    challenge: string,
    code: string,
  ): Promise<{ user: AuthUser; recoveryCodes?: string[] }> => {
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...appModeHeaders() },
      body: JSON.stringify({
        action: step === "verify" ? "2fa-verify" : "2fa-setup",
        challenge,
        code,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new AuthError(data.error || "Sign in failed");
    const signedInUser = data.user as AuthUser;
    sessionEpochRef.current += 1;
    setUser(signedInUser);
    setRefreshFailed(false);
    setLoading(false);
    hadSessionRef.current = true;
    return { user: signedInUser, recoveryCodes: data.recoveryCodes };
  };

  const signUp = (
    name: string,
    email: string,
    password: string,
    role: SignupChoice,
    details: { phone: string },
  ) => once("signup", () => signUpNow(name, email, password, role, details));

  const signUpNow = async (
    name: string,
    email: string,
    password: string,
    role: SignupChoice,
    details: { phone: string },
  ) => {
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "signup",
          name,
          email,
          password,
          role,
          phone: details.phone,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new AuthError(data.error || "Sign up failed", data.code);
      }
      // Same words whether or not the email already had an account (see api/auth).
      toast.success(t("Check your inbox"));
    } catch (err) {
      if (!isNotVerified(err)) {
        const message = isUserFacingError(err) ? t(err.message) : t("Sign up failed");
        toast.error(t("Sign up failed"), { description: message });
      }
      throw err;
    }
  };

  const resendVerification = (email: string) => once("resend", () => resendNow(email));

  const resendNow = async (email: string) => {
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend-verification", email }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to resend verification email");
      }
      toast.success(t("Check your inbox"));
    } catch (err) {
      const message = isUserFacingError(err)
        ? t(err.message)
        : t("Failed to resend verification email");
      toast.error(t("Resend failed"), { description: message });
      throw err;
    }
  };

  const updateProfile = async (patch: ProfilePatch): Promise<boolean> => {
    try {
      const res = await fetch("/api/v1/users/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to update profile");
      }
      const data = await res.json();
      setUser((current) =>
        current ? { ...current, ...(data.data as Partial<AuthUser>) } : data.data,
      );
      toast.success(t("Profile updated"));
      return true;
    } catch (err) {
      const message = isUserFacingError(err) ? t(err.message) : t("Failed to update profile");
      toast.error(t("Update failed"), { description: message });
      return false;
    }
  };

  const signOut = () => once("signout", signOutNow);

  const signOutNow = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    } finally {
      sessionEpochRef.current += 1;
      setUser(null);
      setRefreshFailed(false);
      hadSessionRef.current = false;
      toast.success(t("Signed out successfully"));
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        refreshFailed,
        signIn,
        completeTwoFactor,
        signUp,
        resendVerification,
        updateProfile,
        signOut,
        retrySession: refresh,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};
