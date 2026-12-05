/**
 * Account verification (client decision 2026-12-03). Owners, property managers
 * and developers send documents; Custodian Homes checks them. Until then they
 * can set up and run everything privately, but nothing they list goes public
 * (Find a Home, the Marketplace, developer projects). Pure module: shared by
 * the server and the screens.
 */

export const VERIFICATION_STATUSES = ["none", "pending", "verified", "rejected"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const DOCUMENT_KINDS = [
  "id",
  "title_deed",
  "ownership_proof",
  "business_registration",
  "earb_licence",
  "other",
] as const;
export type VerificationDocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_LABELS: Record<VerificationDocumentKind, string> = {
  id: "National ID or passport",
  title_deed: "Title deed",
  ownership_proof: "Sale agreement or other proof of ownership",
  business_registration: "Business registration certificate",
  earb_licence: "Estate Agents Registration Board (EARB) certificate",
  other: "Other document",
};

/** What each kind of account must send before it can be checked. */
export const REQUIRED_DOCUMENTS: Record<string, VerificationDocumentKind[][]> = {
  // Each inner list is "one of these".
  owner: [["id"], ["title_deed", "ownership_proof"]],
  manager: [["business_registration"], ["earb_licence"]],
  developer: [["business_registration"]],
};

export const VERIFICATION_REQUIRED_MESSAGE =
  "Verify your account before anything goes public. Send your documents in Settings, Identity & verification.";
export const VERIFICATION_REQUIRED_CODE = "verification_required";

/** Which "one of these" groups are still missing. */
export function missingDocuments(
  accountType: string,
  documents: { kind: string }[],
): VerificationDocumentKind[][] {
  const have = new Set(documents.map((d) => d.kind));
  return (REQUIRED_DOCUMENTS[accountType] ?? REQUIRED_DOCUMENTS.owner).filter(
    (group) => !group.some((kind) => have.has(kind)),
  );
}

/** May this account put something on a public page? */
export function canPublish(user: {
  role?: string;
  verification?: { status?: string } | null;
}): boolean {
  if (user.role === "system-admin") return true;
  if (user.role !== "admin") return true; // brokers and others have their own checks
  return user.verification?.status === "verified";
}
