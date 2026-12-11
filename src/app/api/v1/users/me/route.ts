import bcrypt from "bcryptjs";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { isDuplicateKeyError, readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { isValidMobile } from "@/lib/phone";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { profileUpdate } from "@/lib/schemas";
import { alertAccount } from "@/lib/security-alerts";
import { issueSession } from "@/lib/session";
import { User } from "@/models/User";

// The ID number is not part of the profile: it lives in Identity & verification
// (`/api/v1/users/me/kyc`, decision 2026-12-05).
const PROFILE_FIELDS = "name email role phone whatsapp userCode";

interface ProfileDoc {
  _id: unknown;
  name?: string;
  email?: string;
  role?: string;
  phone?: string;
  whatsapp?: string;
  userCode?: string;
}

function serialize(user: ProfileDoc) {
  return {
    id: String(user._id),
    name: user.name ?? "",
    email: user.email ?? "",
    role: user.role ?? "",
    phone: user.phone ?? "",
    whatsapp: user.whatsapp ?? "",
    userCode: user.userCode ?? "",
  };
}

/** The authenticated user's own contact details. */
export async function GET(request: NextRequest) {
  const authError = await requirePermission(request, "settings:read");
  if (authError) return authError;

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectToDatabase();
  const user = (await User.findById(auth.userId)
    .select(PROFILE_FIELDS)
    .lean()) as ProfileDoc | null;
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  return NextResponse.json({ data: serialize(user) });
}

function isDuplicatePhone(error: unknown): boolean {
  const keyPattern = (error as { keyPattern?: Record<string, unknown> }).keyPattern;
  return isDuplicateKeyError(error) && Boolean(keyPattern && "phone" in keyPattern);
}

/** Updates the authenticated user's own contact details. */
export async function PATCH(request: NextRequest) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const authError = await requirePermission(request, "settings:write");
  if (authError) return authError;

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await readJsonBody(request);
  const parsed = profileUpdate.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid profile payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  await connectToDatabase();

  // A password without the current one only for an invited account that has just
  // opened its own email link (30 minutes) and never chose one. Anyone else uses
  // Settings → Sign-in & security, which asks for the current password. Without
  // this, a stolen session could take the account over.
  let passwordChosen = false;
  if (parsed.data.password !== undefined) {
    const account = await User.findById(auth.userId)
      .select("passwordSetAt passwordSetupUntil")
      .lean<{ passwordSetAt?: Date; passwordSetupUntil?: Date }>();
    const allowed =
      !account?.passwordSetAt &&
      account?.passwordSetupUntil instanceof Date &&
      account.passwordSetupUntil.getTime() > Date.now();
    if (!allowed) {
      return NextResponse.json(
        { error: "To change your password, use Sign-in & security and enter your current one." },
        { status: 403 },
      );
    }
    passwordChosen = true;
  }

  // A new or changed number must be a real mobile for its country (decision
  // 2026-12-05). A number saved before that check stays as it is, so saving
  // only a new name never fails because of it.
  let phoneChanged = false;
  const newNumbers = [parsed.data.phone, parsed.data.whatsapp].filter((value): value is string =>
    Boolean(value),
  );
  if (newNumbers.length > 0) {
    const current = await User.findById(auth.userId)
      .select("phone whatsapp")
      .lean<{ phone?: string; whatsapp?: string }>();
    phoneChanged =
      Boolean(current?.phone) && Boolean(parsed.data.phone) && parsed.data.phone !== current?.phone;
    const kept = new Set([current?.phone ?? "", current?.whatsapp ?? ""].filter(Boolean));
    if (newNumbers.some((value) => !kept.has(value) && !isValidMobile(value))) {
      return NextResponse.json(
        { error: "Enter a valid mobile number with its country code" },
        { status: 400 },
      );
    }
  }

  const set: Record<string, string | Date> = {};
  if (parsed.data.name !== undefined) set.name = parsed.data.name;
  if (parsed.data.phone !== undefined) set.phone = parsed.data.phone;
  // Not a confirmed number: sign-in doesn't link tenancies by it.
  if (phoneChanged) set.phoneChangedAt = new Date();
  if (parsed.data.whatsapp !== undefined) set.whatsapp = parsed.data.whatsapp;
  if (passwordChosen && parsed.data.password !== undefined) {
    set.passwordHash = await bcrypt.hash(parsed.data.password, 12);
    set.passwordSetAt = new Date();
  }

  if (Object.keys(set).length > 0) {
    try {
      await User.updateOne(
        { _id: auth.userId },
        passwordChosen
          ? { $set: set, $unset: { passwordSetupUntil: 1 }, $inc: { tokenVersion: 1 } }
          : { $set: set },
      );
    } catch (error) {
      // Another account already has this mobile number (unique index): say so, not a 500.
      if (isDuplicatePhone(error)) {
        return NextResponse.json(
          { error: "This mobile number is already used by another account" },
          { status: 409 },
        );
      }
      throw error;
    }
    if (phoneChanged) alertAccount(auth.userId, "phone-changed", { request });
    if (passwordChosen) alertAccount(auth.userId, "password-changed", { request });
  }

  const user = (await User.findById(auth.userId)
    .select(PROFILE_FIELDS)
    .lean()) as ProfileDoc | null;
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const response = NextResponse.json({ data: serialize(user) });
  if (passwordChosen) {
    // Other sessions end with the new password; this device keeps a fresh one.
    const fresh = await User.findById(auth.userId)
      .select("email role name tokenVersion")
      .lean<{ _id: unknown; email: string; role: string; name?: string; tokenVersion?: number }>();
    if (fresh) issueSession(response, fresh);
  }
  return response;
}
