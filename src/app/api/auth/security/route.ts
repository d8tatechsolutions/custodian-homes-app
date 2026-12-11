import bcrypt from "bcryptjs";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { alertAccount } from "@/lib/security-alerts";
import { isAppRequest, issueSession } from "@/lib/session";
import { User } from "@/models/User";

const input = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("change-password"),
      currentPassword: z.string().min(1).max(200),
      newPassword: z.string().min(8, "At least 8 characters").max(200),
    })
    .strict(),
  z.object({ action: z.literal("sign-out-other-devices") }).strict(),
]);

interface Account {
  _id: unknown;
  email: string;
  role: string;
  name?: string;
  passwordHash?: string;
  tokenVersion?: number;
}

/**
 * Settings → Sign-in & security, for the signed-in person:
 * - "change-password": needs the current password; every other session ends.
 * - "sign-out-other-devices": every other session ends.
 * Both bump `tokenVersion` (which ends every session) and then give this device
 * a fresh session, so the person stays signed in here.
 */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 15 * 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return NextResponse.json(
      { error: first?.path.includes("newPassword") ? first.message : "Invalid request" },
      { status: 400 },
    );
  }

  await connectToDatabase();
  const account = await User.findById(auth.userId)
    .select("email role name passwordHash tokenVersion")
    .lean<Account>();
  if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const set: Record<string, unknown> = {};
  if (parsed.data.action === "change-password") {
    const matches = await bcrypt.compare(parsed.data.currentPassword, account.passwordHash ?? "");
    if (!matches) {
      return NextResponse.json({ error: "Your current password is not correct." }, { status: 400 });
    }
    if (parsed.data.newPassword === parsed.data.currentPassword) {
      return NextResponse.json(
        { error: "Choose a password different from your current one." },
        { status: 400 },
      );
    }
    set.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
    set.passwordSetAt = new Date();
  }

  const nextVersion = (account.tokenVersion ?? 0) + 1;
  await User.updateOne(
    { _id: account._id },
    { $set: { ...set, tokenVersion: nextVersion }, $unset: { passwordSetupUntil: 1 } },
  );

  if (parsed.data.action === "change-password") {
    alertAccount(String(account._id), "password-changed", { request });
  }

  const response = NextResponse.json({
    message:
      parsed.data.action === "change-password"
        ? "Password changed. Other devices are signed out."
        : "Signed out on every other device.",
  });
  return issueSession(
    response,
    { ...account, tokenVersion: nextVersion },
    {
      app: isAppRequest(request),
    },
  );
}
