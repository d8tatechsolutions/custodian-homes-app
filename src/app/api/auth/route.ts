import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { getAppUrl } from "@/lib/brand";
import {
  isEmailConfigured,
  sendAccountExistsEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "@/lib/email";
import { languageFromCookieHeader, preferredLanguage } from "@/lib/i18n";
import {
  COMING_SOON_CODE,
  COMING_SOON_MESSAGE,
  isBusinessChoice,
  isLaunchPhone,
} from "@/lib/launch-countries";
import { hashLinkToken, storedLinkTokenMatch } from "@/lib/link-tokens";
import { connectToDatabase } from "@/lib/mongoose";
import { isValidMobile } from "@/lib/phone";
import { isProfileComplete } from "@/lib/profile-completion";
import { rateLimitAccount, rateLimitAuth } from "@/lib/rate-limit-auth";
import { type Role, roleRoute } from "@/lib/role-routes";
import { SIGNUP_CHOICES, signupAccount } from "@/lib/roles";
import { isAppRequest, issueSession } from "@/lib/session";
import { linkTenantRecords } from "@/lib/tenant-account";
import {
  checkSecondFactor,
  finishSetup,
  readChallenge,
  signChallenge,
  startSetup,
  twoFactorOf,
  twoFactorRequiredFor,
} from "@/lib/two-factor";
import { withUserCodeRetry } from "@/lib/user-code";
import { normalizeContactEmail, normalizeContactPhone } from "@/lib/user-identity";
import { User } from "@/models/User";

/** A bcrypt hash of a throwaway value (cost 12, like stored passwords). */
const TIMING_EQUALISER_HASH = "$2b$12$MatdkTJdx.ikFS29K4Y0VutZ/AN7eyUpaneosMgkHt/eLkfEHNF5y";

/** Longest password accepted anywhere (bcrypt reads the first 72 bytes; this caps the work). */
const MAX_PASSWORD = 200;

/**
 * An email as typed: spaces around it are dropped and it is lowercased (emails
 * are stored that way); at most 254 characters, 64 before the @ (RFC 5321).
 */
const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Enter a valid email")
  .email("Enter a valid email")
  .refine((value) => value.split("@")[0].length <= 64, "Enter a valid email");

const signInSchema = z
  .object({
    identifier: z.string().trim().min(1, "Email or phone required").max(320).optional(),
    email: emailField.optional(),
    password: z
      .string()
      .min(6, "Password must be at least 6 characters")
      .max(MAX_PASSWORD, "Invalid credentials"),
  })
  .refine((data) => data.identifier || data.email, "Email or phone required");

const signUpSchema = z.object({
  name: z.string().trim().max(120).min(2, "Tell us your name"),
  email: emailField,
  password: z.string().min(8, "At least 8 characters").max(MAX_PASSWORD, "Password is too long"),
  // Tenants, custodians and caretakers join by invitation only (decision 2026-12-03).
  // "admin" is the older name for an owner account.
  role: z.enum([...SIGNUP_CHOICES, "admin"]),
  phone: z
    .string()
    .trim()
    .refine((value) => isValidMobile(value), "Enter a valid mobile number with its country code"),
  // The ID number is not asked at sign-up any more (decision 2026-12-05); an
  // older page that still sends one is ignored (zod drops unknown keys).
});

/**
 * Per-action throttle. Credential and email-sending actions get the tightest
 * budgets; verify/reset (token-gated) are looser. Buckets are per IP *and*
 * action, so hammering one endpoint cannot exhaust another's allowance.
 */
const AUTH_RATE_LIMITS: Record<string, { windowMs: number; limit: number }> = {
  signin: { windowMs: 15 * 60_000, limit: 10 },
  signup: { windowMs: 15 * 60_000, limit: 5 },
  "resend-verification": { windowMs: 15 * 60_000, limit: 3 },
  "forgot-password": { windowMs: 15 * 60_000, limit: 3 },
  "reset-password": { windowMs: 15 * 60_000, limit: 10 },
  "verify-email": { windowMs: 15 * 60_000, limit: 10 },
  "2fa-verify": { windowMs: 15 * 60_000, limit: 10 },
  "2fa-setup": { windowMs: 15 * 60_000, limit: 10 },
};
/** How long after opening its email link an invited account may set its first password. */
const PASSWORD_SETUP_WINDOW_MS = 30 * 60_000;
const DEFAULT_AUTH_RATE_LIMIT = { windowMs: 15 * 60_000, limit: 20 };

/** The first problem in plain words, so the form can say what to fix. */
function invalidInput(error: z.ZodError) {
  return NextResponse.json(
    { error: error.issues[0]?.message ?? "Invalid input", issues: error.flatten() },
    { status: 400 },
  );
}

/** Sent when an account exists but its email was never confirmed. */
const NOT_VERIFIED = "EMAIL_NOT_VERIFIED";

function isDuplicatePhone(error: unknown): boolean {
  const e = error as { code?: number; keyPattern?: Record<string, unknown> } | null;
  return e?.code === 11000 && Boolean(e.keyPattern && "phone" in e.keyPattern);
}

function duplicatePhoneResponse() {
  return NextResponse.json(
    { error: "This mobile number is already used by another account" },
    { status: 409 },
  );
}

/**
 * What sign-up says once its email is out. The same words for a new address and
 * for one that already has an account, so the form never reveals which emails
 * are registered (the inbox owner is told in the email instead).
 */
const SIGNUP_SENT_MESSAGE =
  "Check your inbox (and spam folder) for an email from us to finish setting up your account.";

/** What resend says whether or not the email has an unconfirmed account. */
const RESEND_SENT_MESSAGE =
  "If this email has an account that isn't confirmed yet, a new verification link is on its way. Check your inbox (and spam folder).";

/** A verification or reset token as it arrives from a link: plain text, never a query object. */
function isLinkToken(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200;
}

async function generateVerificationToken(): Promise<string> {
  return crypto.randomUUID();
}

export async function POST(request: Request) {
  try {
    const raw = await readJsonBody(request);
    // Malformed JSON or a non-object body is treated as empty (a clear 400 below).
    const body: Record<string, unknown> =
      raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const { action } = body;

    const limitConfig = AUTH_RATE_LIMITS[action as string] ?? DEFAULT_AUTH_RATE_LIMIT;
    const rateLimited = await rateLimitAuth(request, {
      ...limitConfig,
      key: typeof action === "string" ? action : "default",
    });
    if (rateLimited) return rateLimited;

    if (action === "signin") {
      const parsed = signInSchema.safeParse(body);
      if (!parsed.success) return invalidInput(parsed.error);

      await connectToDatabase();
      const rawId = (parsed.data.identifier ?? parsed.data.email ?? "").trim();
      const accountLimited = await rateLimitAccount(rawId, "signin");
      if (accountLimited) return accountLimited;
      let user = null;
      if (rawId.includes("@")) {
        // Emails are stored lowercased, so normalise before lookup.
        user = await User.findOne({ email: normalizeContactEmail(rawId) }).lean();
      } else {
        // Phones are stored in E.164, so accept local/international input.
        const phoneLookup = normalizeContactPhone(rawId);
        if (phoneLookup) {
          user = await User.findOne({ phone: phoneLookup }).lean();
        }
        // Back-compat: look up the raw value when it differs from the
        // normalised form (covers legacy rows that were not yet backfilled).
        if (!user && phoneLookup !== rawId) {
          user = await User.findOne({ phone: rawId }).lean();
        }
      }
      // biome-ignore lint/complexity: useOptionalChain
      if (!user || !user.isActive) {
        // Same bcrypt cost as a real check, so response time doesn't reveal
        // whether the account exists.
        await bcrypt.compare(parsed.data.password, TIMING_EQUALISER_HASH);
        return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
      }
      // An account with no password yet (e.g. a pending invite) fails like a wrong one.
      const isValid = await bcrypt.compare(
        parsed.data.password,
        user.passwordHash || TIMING_EQUALISER_HASH,
      );
      if (!isValid) {
        return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
      }
      // They know the password: from now on it can only be changed with it.
      if (!user.passwordSetAt) {
        await User.updateOne(
          { _id: user._id },
          { $set: { passwordSetAt: new Date() }, $unset: { passwordSetupUntil: 1 } },
        );
      }
      // Checked after the password so a stranger can't learn the account is
      // unconfirmed; the owner gets their email back to request a new link.
      if (!user.isVerified) {
        return NextResponse.json(
          { error: "Please verify your email first", code: NOT_VERIFIED, email: user.email },
          { status: 403 },
        );
      }

      // ACC-6: with two-step sign-in on, the code comes before the session.
      // A role that must have it (none since 2026-12-04) sets it up now.
      const twoFactor = await twoFactorOf(String(user._id));
      if (twoFactor?.enabled) {
        return NextResponse.json({
          twoFactorRequired: true,
          challenge: signChallenge(user, "verify"),
        });
      }
      if (twoFactorRequiredFor(user.role)) {
        const setup = await startSetup(user);
        return NextResponse.json({
          twoFactorSetupRequired: true,
          challenge: signChallenge(user, "setup"),
          secret: setup.secret,
          qr: await qrSvg(setup.url),
        });
      }
      return completeSignIn(request, user);
    }

    if (action === "2fa-verify" || action === "2fa-setup") {
      const purpose = action === "2fa-verify" ? "verify" : "setup";
      const claims = readChallenge(body.challenge, purpose);
      const code = typeof body.code === "string" ? body.code.slice(0, 20) : "";
      if (!claims || !code) {
        return NextResponse.json(
          { error: "Sign in again: this step has expired" },
          { status: 401 },
        );
      }
      const accountLimited = await rateLimitAccount(claims.userId, "two-factor");
      if (accountLimited) return accountLimited;
      await connectToDatabase();
      const user = await User.findById(claims.userId).lean();
      if (!user?.isActive || (user.tokenVersion ?? 0) !== claims.tokenVersion) {
        return NextResponse.json(
          { error: "Sign in again: this step has expired" },
          { status: 401 },
        );
      }
      if (purpose === "verify") {
        if (!(await checkSecondFactor(String(user._id), code))) {
          return NextResponse.json({ error: "That code is not right" }, { status: 401 });
        }
        return completeSignIn(request, user);
      }
      const recoveryCodes = await finishSetup(String(user._id), code);
      if (!recoveryCodes) {
        return NextResponse.json({ error: "That code is not right" }, { status: 401 });
      }
      return completeSignIn(request, user, { recoveryCodes });
    }

    if (action === "signup") {
      const parsed = signUpSchema.safeParse(body);
      if (!parsed.success) return invalidInput(parsed.error);
      // Business accounts open in Kenya and Somalia first (decision 2026-12-10);
      // members sign up from anywhere.
      if (isBusinessChoice(parsed.data.role) && !isLaunchPhone(parsed.data.phone)) {
        return NextResponse.json(
          { error: COMING_SOON_MESSAGE, code: COMING_SOON_CODE },
          { status: 403 },
        );
      }

      await connectToDatabase();
      const email = parsed.data.email.trim().toLowerCase();
      const existing = await User.findOne({ email });
      if (existing) {
        // Adopt a pre-created, not-yet-onboarded caretaker/tenant account
        // (created via the invite flow) instead of duplicating it.
        const adoptable =
          !existing.isActive &&
          !existing.isVerified &&
          (existing.role === "caretaker" ||
            existing.role === "tenant" ||
            existing.role === "custodian" ||
            existing.role === "admin" ||
            existing.role === "broker");
        if (adoptable) {
          const passwordHash = await bcrypt.hash(parsed.data.password, 12);
          const verificationToken = await generateVerificationToken();
          const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

          existing.name = parsed.data.name;
          existing.passwordHash = passwordHash;
          existing.passwordSetAt = new Date();
          existing.isActive = true;
          existing.isVerified = false;
          existing.phone = parsed.data.phone;
          existing.verificationToken = hashLinkToken(verificationToken);
          existing.verificationTokenExpiry = verificationTokenExpiry;
          try {
            await existing.save();
          } catch (error) {
            if (isDuplicatePhone(error)) return duplicatePhoneResponse();
            throw error;
          }

          const appBaseUrl = getAppUrl();
          const verifyUrl = `${appBaseUrl}/auth/verify?token=${verificationToken}`;

          const emailSent = isEmailConfigured()
            ? await sendVerificationEmail(
                email,
                verificationToken,
                parsed.data.name,
                languageFromCookieHeader(request.headers.get("cookie")),
              )
            : false;

          if (!emailSent) {
            if (process.env.NODE_ENV === "development") {
              console.warn(
                `[DEV] Email sending failed. Verification link for ${email}: ${verifyUrl}`,
              );
            }
            return NextResponse.json(
              { error: "Failed to send verification email. Please try again later." },
              { status: 500 },
            );
          }

          return NextResponse.json({
            message: SIGNUP_SENT_MESSAGE,
          });
        }
        // Never reveal whether an email is registered: answer exactly as for a
        // new sign-up and tell the inbox owner instead. The existing account
        // (its password and details) is left as it is.
        const accountLimited = await rateLimitAccount(email, "forgot-password");
        if (accountLimited) return accountLimited;
        let noticeSent: boolean;
        if (existing.isActive && !existing.isVerified) {
          // Not confirmed yet: send a fresh verification link to the owner.
          const freshToken = await generateVerificationToken();
          existing.verificationToken = hashLinkToken(freshToken);
          existing.verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
          await existing.save();
          noticeSent = isEmailConfigured()
            ? await sendVerificationEmail(
                email,
                freshToken,
                existing.name || "there",
                preferredLanguage(
                  (existing as { settings?: { language?: string } }).settings?.language,
                  request.headers.get("cookie"),
                ),
              )
            : false;
        } else {
          noticeSent = isEmailConfigured()
            ? await sendAccountExistsEmail(
                email,
                existing.name || "there",
                preferredLanguage(
                  (existing as { settings?: { language?: string } }).settings?.language,
                  request.headers.get("cookie"),
                ),
              )
            : false;
        }
        if (!noticeSent) {
          return NextResponse.json(
            { error: "Failed to send verification email. Please try again later." },
            { status: 500 },
          );
        }
        return NextResponse.json({ message: SIGNUP_SENT_MESSAGE });
      }

      const passwordHash = await bcrypt.hash(parsed.data.password, 12);
      const verificationToken = await generateVerificationToken();
      const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

      let createdUser: { _id: unknown };
      try {
        createdUser = await withUserCodeRetry((userCode) =>
          User.create({
            email,
            name: parsed.data.name,
            passwordHash,
            passwordSetAt: new Date(),
            ...signupAccount(parsed.data.role === "admin" ? "owner" : parsed.data.role),
            phone: parsed.data.phone,
            verificationToken: hashLinkToken(verificationToken),
            verificationTokenExpiry,
            userCode,
          }),
        );
      } catch (error) {
        if (isDuplicatePhone(error)) return duplicatePhoneResponse();
        throw error;
      }

      const appBaseUrl = getAppUrl();
      const verifyUrl = `${appBaseUrl}/auth/verify?token=${verificationToken}`;

      const emailSent = isEmailConfigured()
        ? await sendVerificationEmail(
            email,
            verificationToken,
            parsed.data.name,
            languageFromCookieHeader(request.headers.get("cookie")),
          )
        : false;

      if (!emailSent) {
        if (process.env.NODE_ENV === "development") {
          console.warn(`[DEV] Email sending failed. Verification link for ${email}: ${verifyUrl}`);
        }
        await User.deleteOne({ _id: createdUser._id });
        return NextResponse.json(
          { error: "Failed to send verification email. Please try again later." },
          { status: 500 },
        );
      }

      return NextResponse.json({
        message: SIGNUP_SENT_MESSAGE,
      });
    }

    if (action === "verify-email") {
      const { token } = body;
      // Text only: an object such as {"$ne": null} would match someone else's pending link.
      if (!isLinkToken(token)) {
        return NextResponse.json({ error: "Verification token required" }, { status: 400 });
      }

      await connectToDatabase();
      const user = await User.findOne({
        verificationToken: storedLinkTokenMatch(token),
        verificationTokenExpiry: { $gt: new Date() },
      });
      if (!user) {
        return NextResponse.json(
          { error: "Invalid or expired verification token" },
          { status: 400 },
        );
      }

      // Activate pending invited accounts (created inactive)
      const isPendingInvite = !user.isActive;
      if (isPendingInvite) {
        user.isActive = true;
      }

      user.isVerified = true;
      // Shown in Settings → Identity & verification (decision 2026-12-05).
      if (!user.emailVerifiedAt) user.emailVerifiedAt = new Date();
      user.verificationToken = undefined;
      user.verificationTokenExpiry = undefined;
      // An invited account never chose a password: opening its own email link
      // lets it set one in Settings for the next 30 minutes, without a current one.
      if (!user.passwordSetAt) {
        user.passwordSetupUntil = new Date(Date.now() + PASSWORD_SETUP_WINDOW_MS);
      }
      await user.save();

      // Bind tenant signups to any unbound Tenant rows carrying the same
      // verified email (lowercased to match signup normalization).
      if (user.role === "tenant") {
        const userId = user._id?.toString() ?? user.id ?? "";
        await linkTenantRecords({ email: user.email.trim().toLowerCase(), userId: "" }, userId);
      }

      const role = user.role as Role;
      const baseDashboard = roleRoute[role] ?? "/dashboard";
      const complete = isProfileComplete(user);
      const redirectTo = complete
        ? baseDashboard
        : `${baseDashboard}/settings/profile?next=${encodeURIComponent(baseDashboard)}`;

      const response = NextResponse.json({
        message: "Email verified successfully",
        user: { email: user.email, name: user.name, role: user.role },
        redirectTo,
      });

      return issueSession(response, user, { app: isAppRequest(request) });
    }

    if (action === "resend-verification") {
      const { email } = body;
      // Text only, and only an email's length: anything else is not an email.
      if (typeof email !== "string" || !email.trim() || email.length > 320) {
        return NextResponse.json({ error: "Email required" }, { status: 400 });
      }
      const normalizedEmail = String(email).trim().toLowerCase();

      const accountLimited = await rateLimitAccount(normalizedEmail, "forgot-password");
      if (accountLimited) return accountLimited;

      await connectToDatabase();
      const user = await User.findOne({ email: normalizedEmail });
      // Same answer for an unknown, an already confirmed and an unconfirmed
      // email, so this form cannot be used to find out who has an account.
      if (!user || user.isVerified) {
        return NextResponse.json({ message: RESEND_SENT_MESSAGE });
      }

      const verificationToken = await generateVerificationToken();
      const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
      user.verificationToken = hashLinkToken(verificationToken);
      user.verificationTokenExpiry = verificationTokenExpiry;
      await user.save();

      const appBaseUrl = getAppUrl();
      const verifyUrl = `${appBaseUrl}/auth/verify?token=${verificationToken}`;

      const emailSent = isEmailConfigured()
        ? await sendVerificationEmail(
            normalizedEmail,
            verificationToken,
            user.name || "User",
            preferredLanguage(
              (user as { settings?: { language?: string } }).settings?.language,
              request.headers.get("cookie"),
            ),
          )
        : false;

      if (!emailSent) {
        if (process.env.NODE_ENV === "development") {
          console.warn(
            `[DEV] Email sending failed. Verification link for ${normalizedEmail}: ${verifyUrl}`,
          );
        }
        return NextResponse.json(
          { error: "Failed to send verification email. Please try again later." },
          { status: 500 },
        );
      }

      return NextResponse.json({
        message: RESEND_SENT_MESSAGE,
      });
    }

    if (action === "forgot-password") {
      const { email } = body;
      // Text only, and only an email's length: anything else is not an email.
      if (typeof email !== "string" || !email.trim() || email.length > 320) {
        return NextResponse.json({ error: "Email required" }, { status: 400 });
      }
      const normalizedEmail = String(email).trim().toLowerCase();

      // Same per-email limit as resend, so one inbox cannot be flooded.
      const accountLimited = await rateLimitAccount(normalizedEmail, "forgot-password");
      if (accountLimited) return accountLimited;

      await connectToDatabase();
      const user = await User.findOne({ email: normalizedEmail });
      if (!user) {
        // Don't reveal if user exists
        return NextResponse.json({
          message: "If the email exists, a password reset link has been sent.",
        });
      }

      const resetToken = await generateVerificationToken();
      const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
      // Its own field: asking for a reset no longer cancels a pending
      // verification link. Only the fingerprint is stored.
      user.resetPasswordToken = hashLinkToken(resetToken);
      user.resetPasswordTokenExpiry = resetTokenExpiry;
      await user.save();

      const resetUrl = `${getAppUrl()}/auth/reset-password?token=${resetToken}`;
      const emailSent = isEmailConfigured()
        ? await sendPasswordResetEmail(
            user.email,
            resetToken,
            user.name || "User",
            preferredLanguage(
              (user as { settings?: { language?: string } }).settings?.language,
              request.headers.get("cookie"),
            ),
          )
        : false;

      if (!emailSent) {
        if (process.env.NODE_ENV === "development") {
          console.warn(
            `[DEV] Password reset email failed. Reset link for ${normalizedEmail}: ${resetUrl}`,
          );
        }
        return NextResponse.json(
          { error: "Failed to send password reset email. Please try again later." },
          { status: 500 },
        );
      }

      return NextResponse.json({
        message: "If the email exists, a password reset link has been sent.",
      });
    }

    if (action === "reset-password") {
      const { token, password } = body;
      // Text only: an object such as {"$ne": null} would match someone else's pending link.
      if (!isLinkToken(token) || typeof password !== "string" || !password) {
        return NextResponse.json({ error: "Token and new password required" }, { status: 400 });
      }
      if (password.length < 8) {
        return NextResponse.json(
          { error: "Password must be at least 8 characters" },
          { status: 400 },
        );
      }
      if (password.length > MAX_PASSWORD) {
        return NextResponse.json({ error: "Password is too long" }, { status: 400 });
      }

      await connectToDatabase();
      const now = new Date();
      let user = await User.findOne({
        resetPasswordToken: hashLinkToken(token),
        resetPasswordTokenExpiry: { $gt: now },
      });
      // Reset links sent before resets had their own field were stored as plain
      // text in the verification field with a 1-hour expiry: honour those until
      // they expire. A 24-hour verification link cannot pass this window, except
      // in its final hour, when it was emailed to the same inbox anyway.
      const legacyLink = !user;
      if (!user) {
        user = await User.findOne({
          verificationToken: token,
          verificationTokenExpiry: { $gt: now, $lte: new Date(now.getTime() + 60 * 60 * 1000) },
        });
      }
      if (!user) {
        return NextResponse.json({ error: "Invalid or expired reset token" }, { status: 400 });
      }

      user.passwordHash = await bcrypt.hash(password, 12);
      user.passwordSetAt = new Date();
      user.passwordSetupUntil = undefined;
      user.resetPasswordToken = undefined;
      user.resetPasswordTokenExpiry = undefined;
      if (legacyLink) {
        user.verificationToken = undefined;
        user.verificationTokenExpiry = undefined;
      }
      // A reset signs the account out everywhere: sessions opened before it stop working.
      user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      await user.save();

      return NextResponse.json({ message: "Password reset successfully. You can now sign in." });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (_error) {
    console.error("Auth error:", _error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * The end of every sign-in (password, then the two-step code when on): link
 * tenant records and issue the session.
 */
async function completeSignIn(
  request: Request,
  user: {
    _id?: unknown;
    id?: string;
    role: string;
    email?: string;
    phone?: string;
    name?: string;
    tokenVersion?: number;
  },
  extra: Record<string, unknown> = {},
) {
  // Bind tenant signups to any unbound Tenant rows carrying the same email
  // (normalised to match signup storage). This heals tenancies created before
  // the verify-email bind existed or where verification ran before the Tenant
  // row was added. Phone-only accounts bind by phone instead.
  if (user.role === "tenant") {
    const userId = user._id?.toString() ?? user.id ?? "";
    if (user.email) {
      await linkTenantRecords({ email: user.email.trim().toLowerCase(), userId: "" }, userId);
    } else if (user.phone) {
      await linkTenantRecords({ phone: user.phone, userId: "" }, userId);
    }
  }
  const response = NextResponse.json({
    user: { email: user.email, phone: user.phone, name: user.name, role: user.role },
    ...extra,
  });
  return issueSession(response, user as never, { app: isAppRequest(request) });
}

/** The authenticator app's QR code, as an SVG. */
async function qrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", margin: 1, width: 200 });
}
