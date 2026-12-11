import { createHash, randomBytes } from "node:crypto";
import { after, type NextResponse } from "next/server";
import { hitDurableLimit } from "@/lib/durable-rate-limit";
import { plainText, type Translate } from "@/lib/i18n/plain";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { cookieFromHeader } from "@/lib/session-constants";
import { User } from "@/models/User";

/**
 * Account alerts (client decision 2026-12-10): the account's owner hears, in
 * the app and always by email, when something happens that they would want to
 * know was not them. Best-effort: an alert never blocks or fails what the
 * person was doing.
 */

export const DEVICE_COOKIE = "ch-device";
const DEVICE_COOKIE_DAYS = 400;
const MAX_DEVICES = 20;
/** Wrong passwords within the hour before the account's owner is told. */
const WRONG_PASSWORDS = 5;
const HOUR = 60 * 60_000;

export type SecurityAlert =
  | "new-device"
  | "wrong-passwords"
  | "password-changed"
  | "two-step-on"
  | "two-step-off"
  | "phone-changed"
  | "payment-details";

const COPY: Record<SecurityAlert, { title: string; body: string }> = {
  "new-device": {
    title: "New sign-in to your account",
    body: "Your account was signed in to from a new device: {device}, on {time}. If it wasn't you, change your password in Settings, which signs out every other device.",
  },
  "wrong-passwords": {
    title: "Several wrong passwords on your account",
    body: "Someone has tried to sign in to your account with a wrong password several times, most recently on {time}. If it wasn't you, choose a new password and turn on two-step sign-in in Settings.",
  },
  "password-changed": {
    title: "Your password was changed",
    body: 'The password of your account was changed on {time}, from {device}. If it wasn\'t you, use "Forgot password" on the sign-in page straight away.',
  },
  "two-step-on": {
    title: "Two-step sign-in turned on",
    body: "Two-step sign-in was turned on for your account on {time}. If it wasn't you, change your password in Settings, which signs out every other device.",
  },
  "two-step-off": {
    title: "Two-step sign-in turned off",
    body: "Two-step sign-in was turned off for your account on {time}. If it wasn't you, change your password in Settings, which signs out every other device.",
  },
  "phone-changed": {
    title: "Your mobile number was changed",
    body: "The mobile number on your account was changed on {time}. If it wasn't you, change your password in Settings, which signs out every other device.",
  },
  "payment-details": {
    title: "Your payment details were changed",
    body: "The M-Pesa details that receive your rent were changed on {time}. If it wasn't you, change your password in Settings and check the details at once.",
  },
};

/** Every alert's words, so the tests can check they are translated. */
export const SECURITY_ALERT_COPY = COPY;

/** "Chrome, Windows" from a browser's user-agent, for people to recognise. */
export function deviceName(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const browser = /EdgA?\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome|CriOS/.test(ua)
            ? "Chrome"
            : /Safari/.test(ua)
              ? "Safari"
              : "";
  const system = /iPhone|iPod/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : "";
  return [browser, system].filter(Boolean).join(", ");
}

function alertTime(now: Date): string {
  const text = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Nairobi",
  }).format(now);
  return `${text} EAT`;
}

/** Runs once the response is sent, or at once outside a request (tests). */
function soon(job: () => Promise<unknown>): void {
  const run = () => job().catch((error) => console.error("[security-alerts]", error));
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Tells the account's owner, without keeping the request waiting. */
export function alertAccount(
  userId: string,
  alert: SecurityAlert,
  options: { request?: Request; eventId?: string; now?: Date } = {},
): void {
  const now = options.now ?? new Date();
  const userAgent = options.request?.headers.get("user-agent");
  soon(async () => {
    await connectToDatabase();
    const account = (await User.findById(userId).select("role").lean()) as {
      role?: string;
    } | null;
    if (!account) return;
    const { title, body } = COPY[alert];
    const words = (t: Translate) => ({
      title: t(title),
      body: t(body, {
        device: deviceName(userAgent) || t("an unknown device"),
        time: alertTime(now),
      }),
    });
    await notifyUser(userId, {
      type: "security:alert",
      ...words(plainText),
      localize: words,
      link: `/dashboard/${account.role}/settings/security`,
      channels: ["in-app", "email"],
      data: { eventId: options.eventId ?? `${alert}:${userId}:${now.getTime()}` },
    });
  });
}

function hashDevice(id: string): string {
  return createHash("sha256").update(`device:${id}`).digest("hex");
}

/**
 * Remembers the device a sign-in came from (a random cookie; the account keeps
 * only its hash) and tells the owner when it is a new one. The first device an
 * account is seen on is just remembered.
 */
export async function noteSignIn(
  request: Request,
  response: NextResponse,
  userId: string,
): Promise<void> {
  try {
    const cookie = cookieFromHeader(request.headers.get("cookie"), DEVICE_COOKIE) ?? "";
    const deviceId = /^[A-Za-z0-9_-]{32,64}$/.test(cookie)
      ? cookie
      : randomBytes(32).toString("base64url");
    const hash = hashDevice(deviceId);
    const now = new Date();
    const account = (await User.findById(userId).select("+knownDevices").lean()) as {
      knownDevices?: { hash: string }[];
    } | null;
    if (!account) return;
    const known = account.knownDevices ?? [];
    if (known.some((d) => d.hash === hash)) {
      await User.updateOne(
        { _id: userId, "knownDevices.hash": hash },
        { $set: { "knownDevices.$.seenAt": now } },
      );
    } else {
      await User.updateOne(
        { _id: userId },
        {
          $push: {
            knownDevices: {
              $each: [{ hash, seenAt: now }],
              $sort: { seenAt: 1 },
              $slice: -MAX_DEVICES,
            },
          },
        },
      );
      if (known.length > 0) alertAccount(userId, "new-device", { request, now });
    }
    response.cookies.set(DEVICE_COOKIE, deviceId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: DEVICE_COOKIE_DAYS * 24 * 60 * 60,
      path: "/api/auth",
    });
  } catch (error) {
    console.error("[security-alerts] sign-in not noted", error);
  }
}

/**
 * A wrong password was typed for this account: at the sixth within the hour
 * its owner is told, once an hour at most. Runs after the answer is sent, so
 * the time sign-in takes still says nothing about which accounts exist.
 */
export function noteWrongPassword(userId: string, request: Request): void {
  soon(async () => {
    const { limited } = await hitDurableLimit(`wrong-password:${userId}`, {
      windowMs: HOUR,
      limit: WRONG_PASSWORDS,
    });
    if (!limited) return;
    alertAccount(userId, "wrong-passwords", {
      request,
      eventId: `wrong-passwords:${userId}:${Math.floor(Date.now() / HOUR)}`,
    });
  });
}
