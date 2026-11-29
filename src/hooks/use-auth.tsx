"use client";

import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

export type Role = "tenant" | "caretaker" | "custodian" | "admin" | "broker" | "system-admin";

export interface AuthUser {
  id: string;
  email?: string;
  name?: string;
  role: Role;
  privileges?: string[];
  /** "agent" for a caretaker the owner marked as their managing agent. */
  staffTitle?: string;
  managedByOwnerId?: string;
  /** Mobile number in E.164 form, e.g. "+254712345678". */
  phone?: string;
  /** WhatsApp number in E.164 form; empty means "same as phone". */
  whatsapp?: string;
  /** National ID number (PII — never exposed outside the owner's own session). */
  nationalId?: string;
  /** Non-secret account identifier (`CXXXXXX`); shown as plain text, never masked. */
  userCode?: string;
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

function isNotVerified(err: unknown): boolean {
  return err instanceof AuthError && err.code === EMAIL_NOT_VERIFIED;
}

export interface ProfilePatch {
  name?: string;
  phone?: string;
  whatsapp?: string;
  nationalId?: string;
  password?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  refreshFailed: boolean;
  signIn: (identifier: string, password: string) => Promise<AuthUser>;
  signUp: (
    name: string,
    email: string,
    password: string,
    role: Role,
    details: { phone: string; nationalId: string },
  ) => Promise<void>;
  resendVerification: (email: string) => Promise<void>;
  updateProfile: (patch: ProfilePatch) => Promise<boolean>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshFailed, setRefreshFailed] = useState(false);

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

  const refresh = useCallback(async () => {
    const epoch = sessionEpochRef.current;
    const isStale = () => epoch !== sessionEpochRef.current;
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (isStale()) return;
      if (res.ok) {
        const data = await res.json();
        if (isStale()) return;
        // `user: null` means the visitor is anonymous — a normal state on the
        // login page and right after signing out, not an expired session.
        const nextUser = (data.user ?? null) as AuthUser | null;
        setUser(nextUser);
        if (nextUser) hadSessionRef.current = true;
        setRefreshFailed(false);
        return;
      }
      setUser(null);
      setRefreshFailed(true);
      if (
        res.status === 401 &&
        hadSessionRef.current &&
        typeof window !== "undefined" &&
        window.location.pathname.startsWith("/dashboard")
      ) {
        toast.error("Session expired", { description: "Please sign in again." });
      }
    } catch {
      if (isStale()) return;
      setUser(null);
      setRefreshFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const signIn = async (identifier: string, password: string): Promise<AuthUser> => {
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "signin", identifier, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new AuthError(data.error || "Sign in failed", data.code, data.email);
      }
      const data = await res.json();
      const signedInUser = data.user as AuthUser;
      sessionEpochRef.current += 1;
      setUser(signedInUser);
      setRefreshFailed(false);
      setLoading(false);
      hadSessionRef.current = true;
      toast.success("Welcome back!");
      return signedInUser;
    } catch (err) {
      // The page shows the "check your inbox" panel for unconfirmed accounts.
      if (!isNotVerified(err)) {
        const message = err instanceof Error ? err.message : "Sign in failed";
        toast.error("Sign in failed", { description: message });
      }
      throw err;
    }
  };

  const signUp = async (
    name: string,
    email: string,
    password: string,
    role: Role,
    details: { phone: string; nationalId: string },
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
          nationalId: details.nationalId,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new AuthError(data.error || "Sign up failed", data.code);
      }
      // Same words whether or not the email already had an account (see api/auth).
      toast.success("Check your inbox");
    } catch (err) {
      if (!isNotVerified(err)) {
        const message = err instanceof Error ? err.message : "Sign up failed";
        toast.error("Sign up failed", { description: message });
      }
      throw err;
    }
  };

  const resendVerification = async (email: string) => {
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
      toast.success("Check your inbox");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to resend verification email";
      toast.error("Resend failed", { description: message });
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
      toast.success("Profile updated");
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to update profile";
      toast.error("Update failed", { description: message });
      return false;
    }
  };

  const signOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    } finally {
      sessionEpochRef.current += 1;
      setUser(null);
      setRefreshFailed(false);
      hadSessionRef.current = false;
      toast.success("Signed out successfully");
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        refreshFailed,
        signIn,
        signUp,
        resendVerification,
        updateProfile,
        signOut,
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
