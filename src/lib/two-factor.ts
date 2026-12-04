import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { BRAND } from "@/lib/brand";
import { getJwtSecret, JWT_ALGORITHM } from "@/lib/jwt";
import { matchTotp, newTotpSecret, otpauthUrl } from "@/lib/totp";
import { User } from "@/models/User";

/**
 * Two-step sign-in with an authenticator app (client decision ACC-6,
 * 2026-12-03): optional for everyone, system administrators included
 * (2026-12-04; see `TWO_FACTOR_REQUIRED_ROLES`).
 *
 * - The app secret is stored encrypted (AES-256-GCM, key derived from the
 *   session secret) and never selected unless asked for (`+twoFactor`).
 * - After the password, sign-in returns a 10-minute challenge instead of a
 *   session; the session is issued once the code is right.
 * - A code works once (`lastStep`), and 8 one-time recovery codes (stored
 *   hashed) cover a lost phone.
 */

export interface TwoFactorState {
  enabled?: boolean;
  secretEnc?: string;
  pendingSecretEnc?: string;
  lastStep?: number;
  recoveryHashes?: string[];
  enabledAt?: Date | null;
}

const CHALLENGE_MINUTES = 10;
const AUDIENCE = "ch-2fa";

function key(): Buffer {
  return createHash("sha256").update(`${getJwtSecret()}:two-factor`).digest();
}

export function encryptSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

export function decryptSecret(value: string): string | null {
  try {
    const [iv, tag, data] = value.split(".").map((p) => Buffer.from(p, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export type ChallengePurpose = "verify" | "setup";

export function signChallenge(
  user: { _id: unknown; tokenVersion?: number },
  purpose: ChallengePurpose,
): string {
  return jwt.sign(
    { sub: String(user._id), tv: user.tokenVersion ?? 0, p: purpose },
    getJwtSecret(),
    {
      algorithm: JWT_ALGORITHM,
      audience: AUDIENCE,
      expiresIn: `${CHALLENGE_MINUTES}m`,
    },
  );
}

export function readChallenge(
  token: unknown,
  purpose: ChallengePurpose,
): { userId: string; tokenVersion: number } | null {
  if (typeof token !== "string" || token.length > 2000) return null;
  try {
    const claims = jwt.verify(token, getJwtSecret(), {
      algorithms: [JWT_ALGORITHM],
      audience: AUDIENCE,
    }) as { sub?: string; tv?: number; p?: string };
    if (!claims.sub || claims.p !== purpose) return null;
    return { userId: claims.sub, tokenVersion: claims.tv ?? 0 };
  } catch {
    return null;
  }
}

const hashCode = (code: string) =>
  createHash("sha256").update(code.replace(/[\s-]/g, "").toLowerCase()).digest("hex");

/** 8 recovery codes like "k3f9-2mq7", and their hashes for storage. */
export function newRecoveryCodes(): { codes: string[]; hashes: string[] } {
  const codes = Array.from({ length: 8 }, () => {
    const raw = randomBytes(5).toString("hex").slice(0, 8);
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
  });
  return { codes, hashes: codes.map(hashCode) };
}

/** A fresh secret waiting to be confirmed, with what the authenticator app needs. */
export async function startSetup(user: { _id: unknown; email?: string; phone?: string }) {
  const secret = newTotpSecret();
  const pendingSecretEnc = encryptSecret(secret);
  // A null or missing block is written whole (a dotted path cannot go inside null).
  const fresh = await User.updateOne(
    { _id: user._id, twoFactor: null },
    {
      $set: {
        twoFactor: {
          enabled: false,
          secretEnc: "",
          pendingSecretEnc,
          lastStep: -1,
          recoveryHashes: [],
          enabledAt: null,
        },
      },
    },
  );
  if ((fresh?.modifiedCount ?? 0) === 0) {
    await User.updateOne(
      { _id: user._id },
      { $set: { "twoFactor.pendingSecretEnc": pendingSecretEnc } },
    );
  }
  const account = user.email || user.phone || "account";
  return { secret, url: otpauthUrl(BRAND.name, account, secret) };
}

/**
 * Confirms the pending secret with a first code and turns two-step sign-in on.
 * Returns the recovery codes (shown once), or null when the code is wrong.
 */
export async function finishSetup(userId: string, code: string): Promise<string[] | null> {
  const user = (await User.findById(userId).select("+twoFactor").lean()) as {
    _id: unknown;
    twoFactor?: TwoFactorState | null;
  } | null;
  const pending = user?.twoFactor?.pendingSecretEnc;
  const secret = pending ? decryptSecret(pending) : null;
  if (!user || !secret) return null;
  const step = matchTotp(secret, code);
  if (step === null) return null;
  const { codes, hashes } = newRecoveryCodes();
  const result = await User.updateOne(
    { _id: user._id, "twoFactor.pendingSecretEnc": pending },
    {
      $set: {
        "twoFactor.enabled": true,
        "twoFactor.secretEnc": pending,
        "twoFactor.pendingSecretEnc": "",
        "twoFactor.lastStep": step,
        "twoFactor.recoveryHashes": hashes,
        "twoFactor.enabledAt": new Date(),
      },
    },
  );
  return (result?.modifiedCount ?? 0) > 0 ? codes : null;
}

/**
 * Checks a sign-in code (or a recovery code, used up once). The code is
 * claimed on the account, so the same code never works twice, even at once.
 */
export async function checkSecondFactor(userId: string, code: string): Promise<boolean> {
  const user = (await User.findById(userId).select("+twoFactor").lean()) as {
    _id: unknown;
    twoFactor?: TwoFactorState | null;
  } | null;
  const state = user?.twoFactor;
  if (!user || !state?.enabled || !state.secretEnc) return false;
  const secret = decryptSecret(state.secretEnc);
  if (!secret) return false;
  const last = state.lastStep ?? -1;
  const step = matchTotp(secret, code, Date.now(), last);
  if (step !== null) {
    const claimed = await User.updateOne(
      { _id: user._id, "twoFactor.lastStep": state.lastStep ?? null },
      { $set: { "twoFactor.lastStep": step } },
    );
    return (claimed?.modifiedCount ?? 0) > 0;
  }
  const hash = hashCode(code);
  if (!(state.recoveryHashes ?? []).includes(hash)) return false;
  const used = await User.updateOne(
    { _id: user._id, "twoFactor.recoveryHashes": hash },
    { $pull: { "twoFactor.recoveryHashes": hash } },
  );
  return (used?.modifiedCount ?? 0) > 0;
}

export async function twoFactorOf(userId: string): Promise<TwoFactorState | null> {
  const user = (await User.findById(userId).select("+twoFactor").lean()) as {
    twoFactor?: TwoFactorState | null;
  } | null;
  return user?.twoFactor ?? null;
}

/** Turns it off (never for a system administrator, who must keep it). */
export async function disableTwoFactor(userId: string): Promise<void> {
  await User.updateOne(
    { _id: userId },
    {
      $set: {
        "twoFactor.enabled": false,
        "twoFactor.secretEnc": "",
        "twoFactor.pendingSecretEnc": "",
        "twoFactor.recoveryHashes": [],
        "twoFactor.enabledAt": null,
      },
    },
  );
}

/**
 * Roles that must use two-step sign-in. None: the client made it optional for
 * system administrators too (2026-12-04). A role listed here is asked to set it
 * up at sign-in and cannot turn it off.
 */
export const TWO_FACTOR_REQUIRED_ROLES: readonly string[] = [];
export function twoFactorRequiredFor(role: string): boolean {
  return TWO_FACTOR_REQUIRED_ROLES.includes(role);
}
