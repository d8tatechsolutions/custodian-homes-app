import { getAppUrl } from "@/lib/brand";
import { decryptFieldOrEmpty } from "@/lib/crypto";
import { escapeHtml } from "@/lib/email";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { isUploadedFileUrl } from "@/lib/upload-rules";
import { type DOCUMENT_KINDS, missingDocuments, type VerificationStatus } from "@/lib/verification";
import { User } from "@/models/User";

/**
 * Account verification (client decision 2026-12-03): an owner account sends
 * its details and documents, Custodian Homes approves or rejects. Approval lets
 * its listings go public; rejection says why, and the account can send again.
 */

export class VerificationError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "VerificationError";
  }
}

export interface VerificationDocument {
  kind: (typeof DOCUMENT_KINDS)[number];
  url: string;
  name?: string;
}

export interface VerificationView {
  status: VerificationStatus;
  accountType: string;
  legalName: string;
  registrationNumber: string;
  earbNumber: string;
  documents: { kind: string; url: string; name: string; uploadedAt: string | null }[];
  submittedAt: string | null;
  reviewedAt: string | null;
  note: string;
  missing: string[][];
  /** The ID number is given in Identity & verification; sending needs it (decision 2026-12-05). */
  idNumberAdded: boolean;
}

type UserVerificationDoc = {
  _id: unknown;
  name?: string;
  email?: string;
  role?: string;
  accountType?: string;
  nationalId?: string;
  verification?: {
    status?: VerificationStatus;
    legalName?: string;
    registrationNumber?: string;
    earbNumber?: string;
    documents?: { kind: string; url: string; name?: string; uploadedAt?: Date }[];
    submittedAt?: Date | null;
    reviewedAt?: Date | null;
    note?: string;
  };
};

const iso = (value?: Date | null) => (value ? new Date(value).toISOString() : null);

export function verificationView(user: UserVerificationDoc): VerificationView {
  const v = user.verification ?? {};
  const accountType = user.accountType ?? "owner";
  const documents = (v.documents ?? []).map((d) => ({
    kind: d.kind,
    url: d.url,
    name: d.name ?? "",
    uploadedAt: iso(d.uploadedAt),
  }));
  return {
    status: v.status ?? "none",
    accountType,
    legalName: v.legalName ?? "",
    registrationNumber: v.registrationNumber ?? "",
    earbNumber: v.earbNumber ?? "",
    documents,
    submittedAt: iso(v.submittedAt),
    reviewedAt: iso(v.reviewedAt),
    note: v.note ?? "",
    missing: missingDocuments(accountType, documents),
    idNumberAdded: Boolean(decryptFieldOrEmpty(user.nationalId ?? "").trim()),
  };
}

async function loadOwnerAccount(userId: string): Promise<UserVerificationDoc> {
  await connectToDatabase();
  const user = (await User.findById(userId)
    .select("name email role accountType nationalId verification")
    .lean()) as UserVerificationDoc | null;
  if (user?.role !== "admin") throw new VerificationError("Not found", 404);
  return user;
}

export async function getVerification(userId: string): Promise<VerificationView> {
  return verificationView(await loadOwnerAccount(userId));
}

/**
 * Saves the details and documents, and with `submit` sends them for checking.
 * A verified account can't change them (that would undo the check); a pending
 * one is locked until Custodian Homes answers.
 */
export async function saveVerification(
  userId: string,
  input: {
    legalName: string;
    registrationNumber?: string;
    earbNumber?: string;
    documents: VerificationDocument[];
    submit: boolean;
  },
): Promise<VerificationView> {
  const user = await loadOwnerAccount(userId);
  const status = user.verification?.status ?? "none";
  if (status === "verified") {
    throw new VerificationError("Your account is already verified.", 409);
  }
  if (status === "pending") {
    throw new VerificationError(
      "Your documents are being checked. You can change them once we answer.",
      409,
    );
  }
  for (const doc of input.documents) {
    if (!isUploadedFileUrl(doc.url)) {
      throw new VerificationError("Documents must be uploaded through the app", 400);
    }
  }
  const accountType = user.accountType ?? "owner";
  if (input.submit) {
    const missing = missingDocuments(accountType, input.documents);
    if (missing.length > 0) {
      throw new VerificationError("Add every document the list asks for, then send.", 400);
    }
    if (!input.legalName.trim()) {
      throw new VerificationError("Enter your full legal or business name.", 400);
    }
    if (!decryptFieldOrEmpty(user.nationalId ?? "").trim()) {
      throw new VerificationError(
        "Add your ID number in Identity & verification first, then send.",
        400,
      );
    }
    if (accountType === "manager" && !input.earbNumber?.trim()) {
      throw new VerificationError("Enter your EARB registration number.", 400);
    }
    if (accountType !== "owner" && !input.registrationNumber?.trim()) {
      throw new VerificationError("Enter your business registration number.", 400);
    }
  }
  const now = new Date();
  const set: Record<string, unknown> = {
    "verification.legalName": input.legalName.trim(),
    "verification.registrationNumber": input.registrationNumber?.trim() ?? "",
    "verification.earbNumber": input.earbNumber?.trim() ?? "",
    "verification.documents": input.documents.map((d) => ({
      kind: d.kind,
      url: d.url,
      name: (d.name ?? "").slice(0, 200),
      uploadedAt: now,
    })),
  };
  if (input.submit) {
    set["verification.status"] = "pending";
    set["verification.submittedAt"] = now;
    set["verification.note"] = "";
  }
  // Only while not pending or verified: a review in progress is never overwritten.
  const result = await User.updateOne(
    { _id: userId, "verification.status": { $nin: ["pending", "verified"] } },
    { $set: set },
  );
  if ((result?.modifiedCount ?? 0) === 0 && (result?.matchedCount ?? 0) === 0) {
    throw new VerificationError("Your documents are being checked.", 409);
  }
  if (input.submit) await tellReviewers(user);
  return getVerification(userId);
}

async function tellReviewers(user: UserVerificationDoc) {
  const admins = (await User.find({ role: "system-admin", isActive: true })
    .select("_id")
    .limit(20)
    .lean()) as { _id: unknown }[];
  const name = user.name?.trim() || "An account";
  for (const admin of admins) {
    await notifyUser(String(admin._id), {
      type: "account:verification",
      title: "Account to verify",
      body: `${name} sent documents to be verified.`,
      localize: (t) => ({
        title: t("Account to verify"),
        body: t("{name} sent documents to be verified.", { name }),
      }),
      data: { eventId: `${String(user._id)}:${Date.now()}:submitted`, userId: String(user._id) },
      link: "/dashboard/system-admin/verifications",
      channels: ["in-app"],
    });
  }
}

/** Custodian Homes approves or rejects a pending verification. */
export async function decideVerification(input: {
  userId: string;
  reviewerId: string;
  approve: boolean;
  note?: string;
}): Promise<void> {
  await connectToDatabase();
  const now = new Date();
  const updated = (await User.findOneAndUpdate(
    { _id: input.userId, role: "admin", "verification.status": "pending" },
    {
      $set: {
        "verification.status": input.approve ? "verified" : "rejected",
        "verification.reviewedAt": now,
        "verification.reviewedByUserId": input.reviewerId,
        "verification.note": input.note?.trim() ?? "",
      },
    },
    { returnDocument: "after" },
  ).lean()) as UserVerificationDoc | null;
  if (!updated) throw new VerificationError("This account is not waiting to be checked.", 409);

  const note = input.note?.trim() ?? "";
  await notifyUser(input.userId, {
    type: "account:verification",
    title: input.approve ? "Your account is verified" : "Verification not approved",
    body: input.approve
      ? "Custodian Homes verified your account. Your listings can now go public."
      : `Custodian Homes could not verify your account.${note ? ` ${note}` : ""} Update your documents and send them again.`,
    localize: (t) => ({
      title: t(input.approve ? "Your account is verified" : "Verification not approved"),
      body: input.approve
        ? t("Custodian Homes verified your account. Your listings can now go public.")
        : `${t("Custodian Homes could not verify your account.")}${note ? ` ${note}` : ""} ${t("Update your documents and send them again.")}`,
    }),
    data: {
      eventId: `${input.userId}:${now.getTime()}:${input.approve ? "verified" : "rejected"}`,
    },
    link: "/dashboard/admin/settings/kyc/documents",
    channels: ["in-app", "email"],
    email: {
      subjectPrefix: input.approve ? "Your account is verified" : "Verification not approved",
      content: `<p style="margin: 0 0 16px; font-size: 15px; line-height: 1.6;">${
        input.approve
          ? "Custodian Homes verified your account. Your listings can now go public."
          : `Custodian Homes could not verify your account.${note ? ` ${escapeHtml(note)}` : ""} Update your documents and send them again.`
      }</p>`,
      text: input.approve
        ? "Custodian Homes verified your account. Your listings can now go public."
        : `Custodian Homes could not verify your account. ${note}`,
      linkUrl: `${getAppUrl()}/dashboard/admin/settings/kyc/documents`,
    },
  });
}

/**
 * The queue for Custodian Homes: pending first, then recent decisions. System
 * administrators only (the route checks): it carries the ID number, so the
 * reviewer can match it against the ID document.
 */
export async function verificationQueue(status: VerificationStatus) {
  await connectToDatabase();
  const rows = (await User.find({ role: "admin", "verification.status": status })
    .select("name email phone accountType nationalId verification createdAt")
    .sort({ "verification.submittedAt": 1 })
    .limit(200)
    .lean()) as (UserVerificationDoc & { phone?: string; createdAt?: Date })[];
  return rows.map((row) => ({
    id: String(row._id),
    name: row.name ?? "",
    email: row.email ?? "",
    phone: row.phone ?? "",
    joinedAt: iso(row.createdAt),
    idNumber: decryptFieldOrEmpty(row.nationalId ?? ""),
    ...verificationView(row),
  }));
}
