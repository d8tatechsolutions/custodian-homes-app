import { recordAudit } from "@/lib/audit-records";
import { decryptFieldOrEmpty, encryptField } from "@/lib/crypto";
import { idNumberNeeded } from "@/lib/kyc";
import { connectToDatabase } from "@/lib/mongoose";
import { normalizeNationalId } from "@/lib/phone";
import { BrokerProfile } from "@/models/BrokerProfile";
import { User } from "@/models/User";

/**
 * Identity & verification (KYC), database side (decision 2026-12-05). The ID
 * number is changed only here: Profile no longer takes it, and sign-up no
 * longer asks for it. See `lib/kyc` for the rules.
 */

export class KycError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "KycError";
  }
}

export const ID_NUMBER_LOCKED_MESSAGE =
  "Your ID number was checked when your account was verified, so it can't be changed here. Email us to change it.";

export interface KycView {
  role: string;
  idNumber: {
    /** The account's own number (decrypted); only ever sent to that account. */
    value: string;
    needed: boolean;
    /** Checked (an owner account pending or verified, a verified broker): read-only. */
    locked: boolean;
  };
  email: { address: string; confirmed: boolean; confirmedAt: string | null };
  phone: { number: string; confirmed: false };
  /** Owner accounts: their verification status. */
  documents: { status: string } | null;
  /** Brokers: their business profile status. */
  business: { status: string } | null;
}

interface KycUserDoc {
  _id: unknown;
  role?: string;
  email?: string;
  phone?: string;
  isVerified?: boolean;
  emailVerifiedAt?: Date | null;
  nationalId?: string;
  verification?: { status?: string } | null;
}

async function loadUser(userId: string): Promise<KycUserDoc> {
  await connectToDatabase();
  const user = (await User.findById(userId)
    .select("role email phone isVerified emailVerifiedAt nationalId verification.status")
    .lean()) as KycUserDoc | null;
  if (!user) throw new KycError("Not found", 404);
  return user;
}

async function brokerStatus(userId: string): Promise<string | null> {
  const profile = (await BrokerProfile.findOne({ userId }).select("status").lean()) as {
    status?: string;
  } | null;
  return profile?.status ?? null;
}

function isLocked(user: KycUserDoc, broker: string | null): boolean {
  if (user.role === "admin") {
    const status = user.verification?.status ?? "none";
    return status === "pending" || status === "verified";
  }
  if (user.role === "broker") return broker === "verified";
  return false;
}

export async function getKyc(userId: string): Promise<KycView> {
  const user = await loadUser(userId);
  const broker = user.role === "broker" ? await brokerStatus(userId) : null;
  const email = user.email?.trim() ?? "";
  return {
    role: user.role ?? "",
    idNumber: {
      value: decryptFieldOrEmpty(user.nationalId ?? ""),
      needed: idNumberNeeded(user.role),
      locked: isLocked(user, broker),
    },
    email: {
      address: email,
      confirmed: Boolean(email) && user.isVerified === true,
      confirmedAt: user.emailVerifiedAt ? new Date(user.emailVerifiedAt).toISOString() : null,
    },
    phone: { number: user.phone ?? "", confirmed: false },
    documents: user.role === "admin" ? { status: user.verification?.status ?? "none" } : null,
    business: user.role === "broker" ? { status: broker ?? "none" } : null,
  };
}

/**
 * Saves (or, with "", clears) the account's ID number. Refused once it has been
 * checked; an owner account's lock is part of the update itself, so a
 * verification sent at the same moment can't slip in between.
 */
export async function saveIdNumber(
  userId: string,
  raw: string,
  actor: { userId: string; role: string },
): Promise<KycView> {
  const user = await loadUser(userId);
  const next = normalizeNationalId(raw);
  const current = normalizeNationalId(decryptFieldOrEmpty(user.nationalId ?? ""));
  if (next === current) return getKyc(userId);

  const broker = user.role === "broker" ? await brokerStatus(userId) : null;
  if (isLocked(user, broker)) throw new KycError(ID_NUMBER_LOCKED_MESSAGE, 409);

  const encrypted = next ? encryptField(next) : "";
  const filter: Record<string, unknown> = { _id: userId };
  if (user.role === "admin") {
    filter["verification.status"] = { $nin: ["pending", "verified"] };
  }
  const result = await User.updateOne(filter, { $set: { nationalId: encrypted } });
  if ((result?.matchedCount ?? 0) === 0) throw new KycError(ID_NUMBER_LOCKED_MESSAGE, 409);

  // A broker's profile keeps a copy for Custodian Homes' check: keep it the same.
  if (user.role === "broker") {
    await BrokerProfile.updateOne(
      { userId, status: { $ne: "verified" } },
      { $set: { nationalId: encrypted } },
    );
  }

  await recordAudit({
    actor,
    action: next ? "user.id_number_changed" : "user.id_number_removed",
    entityType: "user",
    entityId: userId,
  });
  return getKyc(userId);
}
