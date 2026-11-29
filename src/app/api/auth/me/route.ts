import jwt from "jsonwebtoken";
import { NextResponse } from "next/server";
import { decryptFieldOrEmpty } from "@/lib/crypto";
import { getJwtSecret, JWT_VERIFY_OPTIONS } from "@/lib/jwt";
import { getManagedOwnerId } from "@/lib/managed-owner";
import { connectToDatabase } from "@/lib/mongoose";
import { isAppRequest, issueSession, SESSION_COOKIE, shouldRenewSession } from "@/lib/session";
import { User } from "@/models/User";

const CLEAR_COOKIE = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 0,
  expires: new Date(0),
  path: "/",
};

/** The session really is over: say so and drop the cookie. */
function signedOut(message: string) {
  const response = NextResponse.json({ error: message }, { status: 401 });
  response.cookies.set(SESSION_COOKIE, "", CLEAR_COOKIE);
  return response;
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
  const token = request.headers
    .get("cookie")
    ?.split("; ")
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.split("=")[1];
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
        managedByOwnerId:
          user.role === "custodian" || user.role === "caretaker"
            ? ((await getManagedOwnerId(String(user._id))) ?? "")
            : "",
        phone: user.phone ?? "",
        whatsapp: user.whatsapp ?? "",
        nationalId: decryptFieldOrEmpty(user.nationalId ?? ""),
        userCode: user.userCode ?? "",
      },
    });

    // Still using the platform: push the idle deadline forward. Once an app
    // session, always an app session (Android shares cookies with Chrome).
    const app = isAppRequest(request) || claims.app === true;
    if (shouldRenewSession(claims, app)) {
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
