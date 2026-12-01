import jwt from "jsonwebtoken";
import type { NextResponse } from "next/server";
import { getJwtSecret, JWT_ALGORITHM } from "@/lib/jwt";
import { APP_MODE_HEADER, clearLegacySessionCookie, SESSION_COOKIE } from "@/lib/session-constants";

/**
 * Sessions end after a stretch of not using the platform, not at a fixed time
 * after sign-in: each visit renews them. Signing out or a password reset
 * (tokenVersion) still ends them at once.
 */
export const SESSION_IDLE_SECONDS = {
  /** Browser: signed out after 7 days without opening the site. */
  web: 60 * 60 * 24 * 7,
  /** Installed app on a phone or tablet: 30 days. */
  app: 60 * 60 * 24 * 30,
} as const;

/** A session older than this is renewed on the next visit (not on every call). */
export const SESSION_RENEW_AFTER_SECONDS = 60 * 60 * 12;

export {
  APP_MODE_HEADER,
  LEGACY_SESSION_COOKIE,
  SESSION_COOKIE,
} from "@/lib/session-constants";

export interface SessionUser {
  _id?: unknown;
  id?: string;
  email: string;
  role: string;
  name?: string;
  tokenVersion?: number;
}

export function isAppRequest(request: Request): boolean {
  return request.headers.get(APP_MODE_HEADER) === "standalone";
}

/** Signs a session for the user and sets the cookie on the response. */
export function issueSession(
  response: NextResponse,
  user: SessionUser,
  options: { app?: boolean } = {},
): NextResponse {
  const app = options.app === true;
  const lifetime = app ? SESSION_IDLE_SECONDS.app : SESSION_IDLE_SECONDS.web;
  const userId = user._id ? String(user._id) : (user.id ?? "");
  const token = jwt.sign(
    {
      userId,
      email: user.email,
      role: user.role,
      name: user.name,
      tokenVersion: user.tokenVersion ?? 0,
      ...(app ? { app: true } : {}),
    },
    getJwtSecret(),
    { expiresIn: lifetime, algorithm: JWT_ALGORITHM },
  );

  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: lifetime,
    path: "/",
  });
  // The cookie's old name goes as soon as the new one is set (rename 2026-12-01).
  return clearLegacySessionCookie(response);
}

/** True when a verified session should be re-issued (old enough, or the app mode changed). */
export function shouldRenewSession(
  claims: { iat?: number; app?: boolean },
  app: boolean,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (app && !claims.app) return true;
  return typeof claims.iat !== "number" || nowSeconds - claims.iat >= SESSION_RENEW_AFTER_SECONDS;
}
