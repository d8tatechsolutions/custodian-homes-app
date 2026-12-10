/** Sale documents and conveyancing stages (no database: shared by screens and the server). */

export const DOCUMENT_KINDS = [
  "id_copy",
  "tax_pin",
  "passport_photo",
  "offer_letter_signed",
  "sale_agreement_signed",
  "proof_of_payment",
  "bank_offer_letter",
  "company_documents",
  "other",
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  id_copy: "ID or passport copy",
  tax_pin: "KRA PIN certificate",
  passport_photo: "Passport photo",
  offer_letter_signed: "Signed offer letter",
  sale_agreement_signed: "Signed sale agreement",
  proof_of_payment: "Proof of payment",
  bank_offer_letter: "Bank offer letter",
  company_documents: "Company documents (CR12, certificate)",
  other: "Other",
};

/** The papers a sale needs: companies need their documents; bank plans the bank's letter. */
export function requiredDocuments(input: { clientKind: string; planType: string }): DocumentKind[] {
  const kinds: DocumentKind[] = [
    "id_copy",
    "tax_pin",
    "offer_letter_signed",
    "sale_agreement_signed",
  ];
  if (input.clientKind === "company") kinds.push("company_documents");
  if (input.planType === "bank") kinds.push("bank_offer_letter");
  return kinds;
}

export const CONVEYANCING_STAGES = [
  "drafting",
  "sent_to_buyer",
  "executed",
  "stamp_duty_paid",
  "registration",
  "registered",
] as const;
export type ConveyancingStage = (typeof CONVEYANCING_STAGES)[number];
export const CONVEYANCING_LABELS: Record<ConveyancingStage, string> = {
  drafting: "Drafting",
  sent_to_buyer: "Sent to buyer",
  executed: "Executed",
  stamp_duty_paid: "Stamp duty paid",
  registration: "Registration in progress",
  registered: "Registered",
};
