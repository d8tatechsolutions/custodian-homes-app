import jwt from "jsonwebtoken";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { bodyLimitProblem } from "@/lib/body-limits";
import { botVerdict, isMachinePath } from "@/lib/bot-guard";
import { getJwtSecret, JWT_VERIFY_OPTIONS } from "@/lib/jwt";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { getDashboardAllowedRoles, getRoleRoute, type Role } from "@/lib/role-routes";
import {
  clearSessionCookies,
  LEGACY_SESSION_COOKIE,
  SESSION_COOKIE,
} from "@/lib/session-constants";

export const config = {
  // Pages and API, excluding static assets, images, robots.txt and the
  // sitemap (crawlers must always be able to read robots.txt).
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap\\.xml|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|txt|xml|woff2?)$).*)",
  ],
};

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** Largest accepted API write body (1 MB). */
const MAX_API_BODY_BYTES = 1_000_000;
/** Changes (POST, PUT, PATCH, DELETE) one person or address may make a minute. */
const API_WRITES_PER_MINUTE = 120;
/** Per-IP ceiling across all API calls, per server instance. */
const API_REQUESTS_PER_MINUTE = 600;

function readToken(token: string): { role?: Role; userId?: string } | null {
  try {
    return jwt.verify(token, getJwtSecret(), JWT_VERIFY_OPTIONS) as {
      role?: Role;
      userId?: string;
    };
  } catch {
    return null;
  }
}

function getRoleFromToken(token: string): Role | null {
  return readToken(token)?.role ?? null;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Bot / scraper blocking (see lib/bot-guard.ts for what is and isn't blocked).
  const verdict = botVerdict(pathname, request.headers.get("user-agent"));
  if (verdict) {
    return new NextResponse("Forbidden", {
      status: 403,
      headers: { "Content-Type": "text/plain", "X-Robots-Tag": "noindex, nofollow" },
    });
  }

  // Cross-site writes are refused for every API route in one place, so no route
  // depends on remembering its own check. Server-to-server callbacks (payments,
  // uploads, cron) send no browser origin headers and are exempt by path too.
  if (
    pathname.startsWith("/api/") &&
    WRITE_METHODS.has(request.method) &&
    !isMachinePath(pathname)
  ) {
    const crossSite = checkSameOrigin(request);
    if (crossSite) return crossSite;

    // No API write needs more than a few tens of KB (the largest is a full
    // property structure). Refuse oversized bodies before any route reads them.
    const declaredLength = Number(request.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_API_BODY_BYTES) {
      return NextResponse.json({ error: "Request is too large" }, { status: 413 });
    }

    // JSON bodies: the real size (a body sent without a length header skips the
    // check above) and every field's length, in one place for all routes.
    // Next.js buffers the body for the proxy, so the route can still read it.
    if (/json/i.test(request.headers.get("content-type") ?? "")) {
      let raw = "";
      try {
        raw = await request.clone().text();
      } catch {
        raw = "";
      }
      if (raw.length > MAX_API_BODY_BYTES) {
        return NextResponse.json({ error: "Request is too large" }, { status: 413 });
      }
      if (raw) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = undefined; // malformed JSON: the route answers it
        }
        const problem = parsed === undefined ? null : bodyLimitProblem(parsed);
        if (problem) {
          return NextResponse.json({ error: `Request refused: ${problem}` }, { status: 413 });
        }
      }
    }
  }

  // The new cookie, or the old-named one until the next renewal swaps it.
  const token =
    request.cookies.get(SESSION_COOKIE)?.value || request.cookies.get(LEGACY_SESSION_COOKIE)?.value;

  // Floor against floods: a generous ceiling across all API calls (a busy
  // dashboard page makes 5-15), and a lower one for changes. Counted per account
  // when signed in, because mobile networks put thousands of people behind one
  // address; per address otherwise. Machine callbacks are exempt;
  // per-route and database-backed limits still apply on top.
  if (pathname.startsWith("/api/") && !isMachinePath(pathname)) {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const userId = token ? readToken(token)?.userId : undefined;
    const who = userId ? `u:${userId}` : ip;
    if (who) {
      const flood = await rateLimit(request, {
        windowMs: 60_000,
        limit: API_REQUESTS_PER_MINUTE,
        key: `api-all:${who}`,
      });
      if (flood instanceof NextResponse) return flood;
      if (WRITE_METHODS.has(request.method)) {
        const writes = await rateLimit(request, {
          windowMs: 60_000,
          limit: API_WRITES_PER_MINUTE,
          key: `api-write:${who}`,
        });
        if (writes instanceof NextResponse) return writes;
      }
    }
  }

  // The installed app opens "/?source=app" (manifest start_url; earlier
  // installs open "/dashboard?source=app"). Signed in: straight to the
  // dashboard. Signed out: the landing page, not the sign-in form.
  const openedFromApp = request.nextUrl.searchParams.get("source") === "app";
  if (pathname === "/" && openedFromApp && token) {
    const role = getRoleFromToken(token);
    if (role) return NextResponse.redirect(new URL(getRoleRoute(role), request.url));
  }
  const signedOutTarget = openedFromApp ? "/" : "/auth";

  if (pathname.startsWith("/dashboard")) {
    if (!token) {
      return NextResponse.redirect(new URL(signedOutTarget, request.url));
    }

    const role = getRoleFromToken(token);
    if (!role) {
      // Expired/malformed token: drop the stale cookie so it stops being
      // sent on subsequent requests (and stops triggering 401s/toasts).
      return clearSessionCookies(NextResponse.redirect(new URL(signedOutTarget, request.url)));
    }

    if (pathname === "/dashboard" || pathname === "/dashboard/") {
      return NextResponse.redirect(new URL(getRoleRoute(role), request.url));
    }

    const allowedRoles = getDashboardAllowedRoles(pathname);
    if (!allowedRoles?.includes(role)) {
      return NextResponse.redirect(new URL(getRoleRoute(role), request.url));
    }
  }

  return NextResponse.next();
}
