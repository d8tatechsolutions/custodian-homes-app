import bcrypt from "bcryptjs";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { auditRequest, recordAudit } from "@/lib/audit-records";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { rateLimitAccount } from "@/lib/rate-limit-auth";
import { alertAccount } from "@/lib/security-alerts";
import {
  checkSecondFactor,
  disableTwoFactor,
  finishSetup,
  newRecoveryCodes,
  startSetup,
  twoFactorOf,
  twoFactorRequiredFor,
} from "@/lib/two-factor";
import { User } from "@/models/User";

/**
 * Settings → Sign-in & security → Two-step sign-in (client decision ACC-6):
 * the signed-in person turns it on with their authenticator app, turns it off
 * (password and a code; never for a system administrator), or gets new
 * recovery codes (a code first).
 */

async function account(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await connectToDatabase();
  const user = (await User.findById(auth.userId)
    .select("_id role email phone passwordHash isActive")
    .lean()) as {
    _id: unknown;
    role: string;
    email?: string;
    phone?: string;
    passwordHash?: string;
    isActive?: boolean;
  } | null;
  if (!user?.isActive) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return user;
}

export async function GET(request: NextRequest) {
  const user = await account(request);
  if (user instanceof NextResponse) return user;
  const state = await twoFactorOf(String(user._id));
  return NextResponse.json({
    data: {
      enabled: Boolean(state?.enabled),
      required: twoFactorRequiredFor(user.role),
      recoveryCodesLeft: state?.enabled ? (state.recoveryHashes ?? []).length : 0,
    },
  });
}

const code = z.string().trim().min(6).max(20);
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("enable"), code }),
  z.object({ action: z.literal("disable"), code, currentPassword: z.string().min(1).max(200) }),
  z.object({ action: z.literal("new-recovery-codes"), code }),
]);

export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 15 * 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const user = await account(request);
  if (user instanceof NextResponse) return user;
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: "Enter the 6-digit code" }, { status: 400 });
  const body = parsed.data;
  const userId = String(user._id);
  const state = await twoFactorOf(userId);
  const audit = (action: string) =>
    recordAudit({
      actor: { userId, role: user.role },
      action,
      entityType: "user",
      entityId: userId,
      request: auditRequest(request),
    });

  if (body.action === "start") {
    if (state?.enabled) {
      return NextResponse.json({ error: "Two-step sign-in is already on" }, { status: 409 });
    }
    const setup = await startSetup(user);
    const qr = await QRCode.toString(setup.url, { type: "svg", margin: 1, width: 200 });
    return NextResponse.json({ data: { secret: setup.secret, qr } });
  }

  const accountLimited = await rateLimitAccount(userId, "two-factor");
  if (accountLimited) return accountLimited;

  if (body.action === "enable") {
    const recoveryCodes = await finishSetup(userId, body.code);
    if (!recoveryCodes)
      return NextResponse.json({ error: "That code is not right" }, { status: 400 });
    await audit("user.two_factor_enabled");
    alertAccount(userId, "two-step-on", { request });
    return NextResponse.json({ data: { recoveryCodes } });
  }

  if (!state?.enabled) {
    return NextResponse.json({ error: "Two-step sign-in is not on" }, { status: 409 });
  }

  if (body.action === "disable") {
    if (twoFactorRequiredFor(user.role)) {
      return NextResponse.json(
        { error: "Your account must keep two-step sign-in on" },
        { status: 403 },
      );
    }
    const passwordOk = await bcrypt.compare(body.currentPassword, user.passwordHash ?? "");
    if (!passwordOk || !(await checkSecondFactor(userId, body.code))) {
      return NextResponse.json({ error: "The password or the code is not right" }, { status: 400 });
    }
    await disableTwoFactor(userId);
    await audit("user.two_factor_disabled");
    alertAccount(userId, "two-step-off", { request });
    return NextResponse.json({ data: { enabled: false } });
  }

  if (!(await checkSecondFactor(userId, body.code))) {
    return NextResponse.json({ error: "That code is not right" }, { status: 400 });
  }
  const { codes, hashes } = newRecoveryCodes();
  await User.updateOne({ _id: user._id }, { $set: { "twoFactor.recoveryHashes": hashes } });
  await audit("user.two_factor_recovery_codes");
  return NextResponse.json({ data: { recoveryCodes: codes } });
}
