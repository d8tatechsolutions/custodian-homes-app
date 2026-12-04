import jwt from "jsonwebtoken";
import { NextResponse } from "next/server";
import { decryptFieldOrEmpty } from "@/lib/crypto";
import { isLanguage } from "@/lib/i18n";
import { getJwtSecret, JWT_VERIFY_OPTIONS } from "@/lib/jwt";
import { getManagedOwnerId } from "@/lib/managed-owner";
import { connectToDatabase } from "@/lib/mongoose";
import { isAppRequest, issueSession, shouldRenewSession } from "@/lib/session";
import { clearSessionCookies, sessionTokenFromHeader } from "@/lib/session-constants";
import { User } from "@/models/User";

/** The session really is over: say so and drop the cookie. */
function signedOut(message: string) {
  return clearSessionCookies(NextResponse.json({ error: message }, { status: 401 }));
}

interface SessionClaims {
  userId: string;
  email?: string;
  name?: string;
  role?: string;
  tokenVersion?: number;
  iat?: number;
  app?: boolean;
}

/** Waits between attempts when the database does not answer. */
const DB_RETRY_DELAYS_MS = [250, 750];

async function loadUser(userId: string) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await connectToDatabase();
      return await User.findById(userId).select("-passwordHash").lean();
    } catch (error) {
      const wait = DB_RETRY_DELAYS_MS[attempt];
      if (wait === undefined) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

export async function GET(request: Request) {
  const { token, legacy } = sessionTokenFromHeader(request.headers.get("cookie"));
  if (!token) {
    // Anonymous visitor: a normal state (login page, after logout), not an
    // expired session. 200 so the client does not surface an error.
    return NextResponse.json({ user: null });
  }

  // Only a bad or expired token ends the session here.
  let claims: SessionClaims;
  try {
    claims = jwt.verify(token, getJwtSecret(), JWT_VERIFY_OPTIONS) as SessionClaims;
  } catch {
    return signedOut("Invalid token");
  }

  try {
    const user = await loadUser(claims.userId);
    if (!user?.isActive) {
      return signedOut("User not found");
    }
    // A password reset or "sign out everywhere" bumps tokenVersion.
    if ((user.tokenVersion ?? 0) !== (claims.tokenVersion ?? 0)) {
      return signedOut("Session expired");
    }

    const response = NextResponse.json({
      user: {
        id: String(user._id),
        email: user.email,
        name: user.name,
        role: user.role,
        privileges: user.privileges ?? [],
        staffTitle: user.staffTitle ?? "",
        accountType: user.role === "admin" ? (user.accountType ?? "owner") : "",
        managedByOwnerId:
          user.role === "custodian" || user.role === "caretaker"
            ? ((await getManagedOwnerId(String(user._id))) ?? "")
            : "",
        phone: user.phone ?? "",
        whatsapp: user.whatsapp ?? "",
        nationalId: decryptFieldOrEmpty(user.nationalId ?? ""),
        userCode: user.userCode ?? "",
        language: isLanguage(user.settings?.language) ? user.settings.language : "en",
        // An invited account that just opened its email link may choose a password
        // without a current one (see users/me); everyone else changes it with one.
        canSetPassword:
          !user.passwordSetAt &&
          user.passwordSetupUntil instanceof Date &&
          user.passwordSetupUntil.getTime() > Date.now(),
      },
    });

    // Still using the platform: push the idle deadline forward. Once an app
    // session, always an app session (Android shares cookies with Chrome).
    const app = isAppRequest(request) || claims.app === true;
    // A session under the cookie's old name is moved to the new name now.
    // A role change (member ⇄ tenant, a team request accepted) is carried into
    // the session at once, so routes that read the role from it agree.
    if (
      legacy ||
      shouldRenewSession(claims, app) ||
      (claims.role !== undefined && claims.role !== user.role)
    ) {
      issueSession(response, user, { app });
    }
    return response;
  } catch (error) {
    // Database trouble says nothing about the session. The token is verified,
    // so keep the visitor signed in with what it carries (no error screen);
    // the client checks again shortly. Every data request still checks the
    // account itself.
    console.error("auth/me: database unavailable, using the session's own details", error);
    if (!claims.role) {
      return NextResponse.json({ error: "Please try again." }, { status: 503 });
    }
    return NextResponse.json({
      user: {
        id: claims.userId,
        email: claims.email ?? "",
        name: claims.name ?? "",
        role: claims.role,
      },
      degraded: true,
    });
  }
}
