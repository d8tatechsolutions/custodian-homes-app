import type { NextResponse } from "next/server";

/** Header the installed app sends so its session gets the longer lifetime. Safe on the client. */
export const APP_MODE_HEADER = "x-app-mode";

/** The session cookie (httpOnly JWT). */
export const SESSION_COOKIE = "ch-session";

/**
 * The cookie's name before the rename on 2026-12-01. It is still read, so nobody
 * is signed out by the rename; the next renewal (`/api/auth/me`) replaces it
 * with `SESSION_COOKIE`, and every sign-out clears both.
 */
export const LEGACY_SESSION_COOKIE = "keja-token";

/** The session token from a raw Cookie header: the new cookie first, then the old one. */
export function sessionTokenFromHeader(cookieHeader: string | null | undefined): {
  token: string | null;
  legacy: boolean;
} {
  const cookies = (cookieHeader ?? "").split(/;\s*/);
  const read = (name: string) => {
    const found = cookies.find((c) => c.startsWith(`${name}=`));
    const value = found?.slice(name.length + 1);
    return value ? value : null;
  };
  const current = read(SESSION_COOKIE);
  if (current) return { token: current, legacy: false };
  const legacy = read(LEGACY_SESSION_COOKIE);
  return { token: legacy, legacy: Boolean(legacy) };
}

const CLEARED = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 0,
  expires: new Date(0),
  path: "/",
};

/** Removes the old-named session cookie only (after a new one was issued). */
export function clearLegacySessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(LEGACY_SESSION_COOKIE, "", CLEARED);
  return response;
}

/** Signs the browser out: clears the session cookie under both names. */
export function clearSessionCookies(response: NextResponse): NextResponse {
  response.cookies.set(SESSION_COOKIE, "", CLEARED);
  return clearLegacySessionCookie(response);
}
