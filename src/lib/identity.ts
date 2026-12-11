import { createHmac, timingSafeEqual } from "node:crypto";
import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { getAppUrl } from "@/lib/brand";
import { getJwtSecret } from "@/lib/jwt";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { toIso2, userCountry } from "@/lib/user-country";
import { SalesClient } from "@/models/crm/Sales";
import { IdentityCheck } from "@/models/IdentityCheck";
import { User } from "@/models/User";

/**
 * Identity checks with Didit (client decision 2026-12-10): ID document,
 * liveness and face match, for developers, owners, property managers, brokers
 * and buyers (tenants may do it too). Built fully and switched off until the
 * client sets the keys (Vercel, the project lead's call):
 *
 *   DIDIT_API_KEY         the application's API key (x-api-key)
 *   DIDIT_WORKFLOW_ID     the KYC workflow to run
 *   DIDIT_WEBHOOK_SECRET  the webhook destination's shared secret
 *
 * Didit API v3 (docs.didit.me, read 2026-12-10): POST /v3/session/ makes a
 * session and returns `session_id` and `url`; the webhook is signed with
 * HMAC-SHA256 (hex) over canonical JSON (`X-Signature-V2`) or the raw body
 * (`X-Signature`), with `X-Timestamp` within 300 seconds. We keep the result
 * only (status, document type, last 4 characters, a keyed hash of the number
 * to spot one document on two accounts), never the photos.
 */

const API = "https://verification.didit.me/v3";
const TOLERANCE_S = 300;

export class IdentityError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "IdentityError";
  }
}

export function isIdentityConfigured(): boolean {
  return Boolean(
    process.env.DIDIT_API_KEY && process.env.DIDIT_WORKFLOW_ID && process.env.DIDIT_WEBHOOK_SECRET,
  );
}

export type CheckStatus = "started" | "in_review" | "verified" | "failed" | "expired" | "abandoned";

/** Didit's status words → ours (null: still going, nothing to record). */
export function mapDiditStatus(status: string): CheckStatus | null {
  switch (status) {
    case "Approved":
      return "verified";
    case "Declined":
      return "failed";
    case "In Review":
      return "in_review";
    case "Abandoned":
      return "abandoned";
    case "Expired":
    case "Kyc Expired":
      return "expired";
    default:
      return null;
  }
}

/** Canonical JSON as Didit signs it: keys sorted at every level, compact. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .map(
        (key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      );
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function hmacHex(secret: string, text: string): string {
  return createHmac("sha256", secret).update(text, "utf8").digest("hex");
}

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** True when a webhook really came from Didit (and is recent). */
export function verifyWebhook(input: {
  rawBody: string;
  headers: { get(name: string): string | null };
  secret: string;
  nowSeconds?: number;
}): boolean {
  const timestamp = Number(input.headers.get("x-timestamp"));
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > TOLERANCE_S) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.rawBody);
  } catch {
    return false;
  }
  const v2 = hmacHex(input.secret, canonicalJson(parsed));
  const raw = hmacHex(input.secret, input.rawBody);
  const given = [
    input.headers.get("x-signature-v2"),
    input.headers.get("x-signature-v2-previous"),
  ].filter(Boolean) as string[];
  if (given.some((sig) => sameHex(sig.toLowerCase(), v2))) return true;
  const givenRaw = [
    input.headers.get("x-signature"),
    input.headers.get("x-signature-previous"),
  ].filter(Boolean) as string[];
  return givenRaw.some((sig) => sameHex(sig.toLowerCase(), raw));
}

/** A keyed hash of the document number: equal numbers match, the number is never stored. */
export function documentHash(country: string, number: string): string {
  const clean = number.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (!clean) return "";
  return createHmac("sha256", getJwtSecret()).update(`id-doc:${country}:${clean}`).digest("hex");
}

interface DocumentFacts {
  documentType: string;
  documentCountry: string;
  last4: string;
  hash: string;
}

/** The ID document from a decision (`id_verifications[]`, or the older single object). */
export function documentOf(decision: unknown): DocumentFacts | null {
  if (!decision || typeof decision !== "object") return null;
  const d = decision as Record<string, unknown>;
  const list = Array.isArray(d.id_verifications)
    ? (d.id_verifications as Record<string, unknown>[])
    : d.id_verification && typeof d.id_verification === "object"
      ? [d.id_verification as Record<string, unknown>]
      : [];
  const doc = list[0];
  if (!doc) return null;
  const number = typeof doc.document_number === "string" ? doc.document_number : "";
  const country = typeof doc.issuing_state === "string" ? doc.issuing_state.slice(0, 3) : "";
  const clean = number.replace(/[^A-Za-z0-9]/g, "");
  return {
    documentType: typeof doc.document_type === "string" ? doc.document_type.slice(0, 40) : "",
    documentCountry: country,
    last4: clean.slice(-4),
    hash: documentHash(country, number),
  };
}

// ------------------------------------------------------------------ starting a check

async function createSession(vendorData: string, callback: string, email?: string) {
  const response = await fetch(`${API}/session/`, {
    method: "POST",
    headers: {
      "x-api-key": process.env.DIDIT_API_KEY ?? "",
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      workflow_id: process.env.DIDIT_WORKFLOW_ID,
      vendor_data: vendorData,
      callback,
      ...(email ? { contact_details: { email } } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    console.error("[identity] Didit session failed", response.status);
    throw new IdentityError("The identity check could not start. Try again later.", 502);
  }
  const body = (await response.json()) as { session_id?: string; url?: string };
  if (!body.session_id || !body.url) {
    throw new IdentityError("The identity check could not start. Try again later.", 502);
  }
  return { sessionId: body.session_id, url: body.url };
}

/** The signed-in person starts their own check (Settings → Identity & verification). */
export async function startAccountCheck(input: {
  userId: string;
  returnPath: string;
  /** The connection's country, kept only as a warning sign for a review. */
  fromCountry?: string;
}): Promise<{ url: string }> {
  if (!isIdentityConfigured()) {
    throw new IdentityError("Identity checks are not switched on yet.", 409);
  }
  await connectToDatabase();
  const user = (await User.findById(input.userId)
    .select("role email identityCheck isActive")
    .lean()) as {
    role?: string;
    email?: string;
    isActive?: boolean;
    identityCheck?: { status?: string };
  } | null;
  if (!user?.isActive) throw new IdentityError("Unauthorized", 401);
  if (user.identityCheck?.status === "verified") {
    throw new IdentityError("Your identity is already verified.", 409);
  }
  const { sessionId, url } = await createSession(
    `user:${input.userId}`,
    `${getAppUrl()}${input.returnPath.startsWith("/") ? input.returnPath : "/"}`,
    user.email,
  );
  await IdentityCheck.updateOne(
    { sessionId },
    {
      $setOnInsert: {
        userId: input.userId,
        requestedByUserId: input.userId,
        purpose: user.role === "broker" ? "broker" : user.role === "tenant" ? "tenant" : "account",
        sessionId,
        url,
        startedFrom: toIso2(input.fromCountry),
      },
    },
    { upsert: true },
  );
  await User.updateOne(
    { _id: input.userId },
    { $set: { "identityCheck.status": "started", "identityCheck.checkId": sessionId } },
  );
  return { url };
}

/** Staff start a check for a buyer at booking; the link is sent to the buyer. */
export async function startClientCheck(input: {
  developerId: string;
  clientId: string;
  requestedByUserId: string;
}): Promise<{ url: string }> {
  if (!isIdentityConfigured()) {
    throw new IdentityError("Identity checks are not switched on yet.", 409);
  }
  await connectToDatabase();
  if (!Types.ObjectId.isValid(input.clientId)) throw new IdentityError("Client not found", 404);
  const client = (await SalesClient.findOne({
    _id: input.clientId,
    developerId: input.developerId,
  })
    .select("email identity")
    .lean()) as { email?: string; identity?: { status?: string } } | null;
  if (!client) throw new IdentityError("Client not found", 404);
  if (client.identity?.status === "verified") {
    throw new IdentityError("This buyer is already verified.", 409);
  }
  const { sessionId, url } = await createSession(
    `client:${input.clientId}`,
    `${getAppUrl()}/identity/done`,
    client.email,
  );
  await IdentityCheck.updateOne(
    { sessionId },
    {
      $setOnInsert: {
        clientId: input.clientId,
        requestedByUserId: input.requestedByUserId,
        purpose: "buyer",
        sessionId,
        url,
      },
    },
    { upsert: true },
  );
  await SalesClient.updateOne(
    { _id: input.clientId },
    { $set: { "identity.status": "pending", "identity.checkId": sessionId } },
  );
  return { url };
}

// ------------------------------------------------------------------ the webhook

/**
 * Records a decision from Didit. Idempotent: the same session can arrive more
 * than once (retries, out of order); a final result is never replaced by an
 * earlier in-between one.
 */
export async function applyDecision(payload: {
  session_id?: string;
  status?: string;
  decision?: unknown;
}): Promise<{ applied: boolean }> {
  const sessionId = typeof payload.session_id === "string" ? payload.session_id : "";
  const status = mapDiditStatus(String(payload.status ?? ""));
  if (!sessionId || !status) return { applied: false };
  await connectToDatabase();
  const check = (await IdentityCheck.findOne({ sessionId }).lean()) as {
    _id: unknown;
    userId?: string;
    clientId?: string;
    status: string;
  } | null;
  if (!check) return { applied: false };
  if (check.status === "verified" || check.status === "failed") return { applied: false };

  const doc = documentOf(payload.decision);
  let next: CheckStatus = status;
  const reasons: string[] = [];
  // One document on two accounts goes to a person instead of passing.
  if (next === "verified" && doc?.hash && check.userId) {
    const elsewhere = await IdentityCheck.exists({
      documentHash: doc.hash,
      status: "verified",
      userId: { $nin: ["", check.userId] },
    });
    if (elsewhere) {
      next = "in_review";
      reasons.push("document_used_on_another_account");
    }
  }
  const now = new Date();
  await IdentityCheck.updateOne(
    { _id: check._id },
    {
      $set: {
        status: next,
        reasons,
        documentType: doc?.documentType ?? "",
        documentCountry: doc?.documentCountry ?? "",
        last4: doc?.last4 ?? "",
        documentHash: doc?.hash ?? "",
        completedAt: ["verified", "failed"].includes(next) ? now : null,
      },
    },
  );
  const result = {
    status: next === "expired" || next === "abandoned" ? "none" : next,
    documentType: doc?.documentType ?? "",
    last4: doc?.last4 ?? "",
    verifiedAt: next === "verified" ? now : null,
    country: next === "verified" ? toIso2(doc?.documentCountry) : "",
  };
  if (check.userId) {
    await User.updateOne(
      { _id: check.userId, "identityCheck.checkId": sessionId },
      {
        $set: {
          "identityCheck.status": result.status,
          "identityCheck.documentType": result.documentType,
          "identityCheck.last4": result.last4,
          "identityCheck.verifiedAt": result.verifiedAt,
          "identityCheck.country": result.country,
        },
      },
    );
    if (next === "verified" || next === "failed") {
      const ok = next === "verified";
      await notifyUser(check.userId, {
        type: "identity:check",
        title: ok ? "Identity verified" : "Identity check not passed",
        body: ok
          ? "Your identity check passed."
          : "Your identity check did not pass. You can try again from Settings.",
        localize: (t) => ({
          title: t(ok ? "Identity verified" : "Identity check not passed"),
          body: ok
            ? t("Your identity check passed.")
            : t("Your identity check did not pass. You can try again from Settings."),
        }),
        data: { eventId: `${sessionId}:${next}` },
        channels: ["in-app", "email"],
      });
    }
  }
  if (check.clientId) {
    await SalesClient.updateOne(
      { _id: check.clientId, "identity.checkId": sessionId },
      {
        $set: {
          "identity.status":
            result.status === "in_review" || result.status === "started"
              ? "pending"
              : result.status,
          "identity.documentType": result.documentType,
          "identity.last4": result.last4,
          "identity.verifiedAt": result.verifiedAt,
        },
      },
    );
  }
  await recordAudit({
    actor: { userId: "didit", role: "system" },
    action: `identity.${next}`,
    entityType: check.userId ? "user" : "sales_client",
    entityId: check.userId || check.clientId || "",
    after: { sessionId, reasons },
  });
  return { applied: true };
}

/** The person's own check, for Settings (never the document number). */
export async function myIdentity(userId: string) {
  await connectToDatabase();
  const user = (await User.findById(userId).select("identityCheck phone").lean()) as {
    phone?: string;
    identityCheck?: {
      status?: string;
      documentType?: string;
      last4?: string;
      verifiedAt?: Date | null;
      country?: string;
    };
  } | null;
  const own = user?.identityCheck;
  return {
    enabled: isIdentityConfigured(),
    status: own?.status ?? "none",
    documentType: own?.documentType ?? "",
    last4: own?.last4 ?? "",
    verifiedAt: own?.verifiedAt ? new Date(own.verifiedAt).toISOString() : null,
    country: userCountry(user),
  };
}

/** System admin: checks waiting for a person (for example one document on two accounts). */
export async function decideReview(input: {
  sessionId: string;
  approve: boolean;
  byUserId: string;
}): Promise<void> {
  await connectToDatabase();
  const check = (await IdentityCheck.findOneAndUpdate(
    { sessionId: input.sessionId, status: "in_review" },
    { $set: { status: input.approve ? "verified" : "failed", completedAt: new Date() } },
  ).lean()) as { userId?: string; clientId?: string; documentCountry?: string } | null;
  if (!check) throw new IdentityError("This check is not waiting for review.", 409);
  const status = input.approve ? "verified" : "failed";
  if (check.userId) {
    await User.updateOne(
      { _id: check.userId },
      {
        $set: {
          "identityCheck.status": status,
          "identityCheck.verifiedAt": input.approve ? new Date() : null,
          "identityCheck.country": input.approve ? toIso2(check.documentCountry) : "",
        },
      },
    );
  }
  if (check.clientId) {
    await SalesClient.updateOne(
      { _id: check.clientId },
      {
        $set: {
          "identity.status": status,
          "identity.verifiedAt": input.approve ? new Date() : null,
        },
      },
    );
  }
  await recordAudit({
    actor: { userId: input.byUserId, role: "system-admin" },
    action: `identity.review_${status}`,
    entityType: "identity_check",
    entityId: input.sessionId,
  });
}

export async function reviewQueue() {
  await connectToDatabase();
  const rows = (await IdentityCheck.find({ status: "in_review" })
    .sort({ updatedAt: 1 })
    .limit(200)
    .lean()) as {
    sessionId: string;
    userId?: string;
    clientId?: string;
    purpose: string;
    reasons?: string[];
    documentType?: string;
    last4?: string;
    documentCountry?: string;
    startedFrom?: string;
    updatedAt?: Date;
  }[];
  const users = (await User.find({
    _id: { $in: rows.map((r) => r.userId).filter((id) => id && Types.ObjectId.isValid(id)) },
  })
    .select("name email role")
    .lean()) as { _id: unknown; name?: string; email?: string; role?: string }[];
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return rows.map((r) => ({
    sessionId: r.sessionId,
    purpose: r.purpose,
    reasons: r.reasons ?? [],
    documentType: r.documentType ?? "",
    last4: r.last4 ?? "",
    documentCountry: toIso2(r.documentCountry),
    // Only shown when it differs from the document's country.
    startedFrom: r.startedFrom && r.startedFrom !== toIso2(r.documentCountry) ? r.startedFrom : "",
    name: byId.get(r.userId ?? "")?.name ?? "",
    email: byId.get(r.userId ?? "")?.email ?? "",
    role: byId.get(r.userId ?? "")?.role ?? "",
    at: new Date(r.updatedAt ?? Date.now()).toISOString(),
  }));
}
