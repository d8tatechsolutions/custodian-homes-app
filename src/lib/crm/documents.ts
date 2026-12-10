import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { BRAND } from "@/lib/brand";
import { type CrmActor, CrmError, requireCan } from "@/lib/crm/actor";
import { statementOf } from "@/lib/crm/money";
import { owedOn } from "@/lib/crm/money-rules";
import { renderSalesPdf, type SalesPdf } from "@/lib/crm/sales-pdf";
import { loadBooking } from "@/lib/crm/stock";
import { PLAN_LABELS, type PlanType } from "@/lib/crm/stock-rules";
import type { Language } from "@/lib/i18n";
import { formatDateIn } from "@/lib/i18n/dates";
import type { Translate } from "@/lib/i18n/plain";
import { issuerFor } from "@/lib/invoice-documents";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { SalesCounter, SalesReceipt } from "@/models/crm/Money";
import { SalesClient } from "@/models/crm/Sales";
import { Development, Reservation } from "@/models/Development";
import { Unit } from "@/models/Unit";

/**
 * Sale documents (CRM phase 3): the checklist of papers for each sale
 * (uploaded by staff or the buyer, then checked), the conveyancing tracker
 * (status only: the lawyer drafts), and the PDFs the platform makes.
 */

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

interface DocRow {
  kind: string;
  status: "missing" | "uploaded" | "checked";
  fileKey?: string;
  fileName?: string;
  uploadedAt?: Date | null;
  checkedAt?: Date | null;
}

/** The checklist with the required papers first (missing ones included). */
export function checklist(
  rows: DocRow[],
  required: DocumentKind[],
): {
  kind: string;
  status: DocRow["status"];
  fileUrl: string;
  fileName: string;
  required: boolean;
  uploadedAt: string | null;
}[] {
  const byKind = new Map<string, DocRow[]>();
  for (const row of rows) byKind.set(row.kind, [...(byKind.get(row.kind) ?? []), row]);
  const out: ReturnType<typeof checklist> = [];
  for (const kind of required) {
    const own = byKind.get(kind) ?? [];
    if (own.length === 0) {
      out.push({
        kind,
        status: "missing",
        fileUrl: "",
        fileName: "",
        required: true,
        uploadedAt: null,
      });
    }
    for (const row of own) {
      out.push({
        kind,
        status: row.status,
        fileUrl: row.fileKey ?? "",
        fileName: row.fileName ?? "",
        required: true,
        uploadedAt: row.uploadedAt ? new Date(row.uploadedAt).toISOString() : null,
      });
    }
  }
  for (const [kind, own] of byKind) {
    if (required.includes(kind as DocumentKind)) continue;
    for (const row of own) {
      out.push({
        kind,
        status: row.status,
        fileUrl: row.fileKey ?? "",
        fileName: row.fileName ?? "",
        required: false,
        uploadedAt: row.uploadedAt ? new Date(row.uploadedAt).toISOString() : null,
      });
    }
  }
  return out;
}

async function addDocument(
  reservationId: string,
  byUserId: string,
  input: { kind: DocumentKind; fileUrl: string; fileName: string },
): Promise<void> {
  const { isUploadedFileUrl } = await import("@/lib/upload-rules");
  if (!isUploadedFileUrl(input.fileUrl)) throw new CrmError("Upload the file here", 400);
  if (!DOCUMENT_KINDS.includes(input.kind)) throw new CrmError("Choose the document", 400);
  const result = await Reservation.updateOne(
    { _id: reservationId, "documents.20": { $exists: false } },
    {
      $push: {
        documents: {
          kind: input.kind,
          status: "uploaded",
          fileKey: input.fileUrl,
          fileName: input.fileName.slice(0, 200),
          uploadedByUserId: byUserId,
          uploadedAt: new Date(),
        },
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new CrmError("This sale has the most documents allowed.", 409);
}

/** Staff upload a paper for the sale. */
export async function uploadSaleDocument(
  actor: CrmActor,
  input: { reservationId: string; kind: DocumentKind; fileUrl: string; fileName: string },
): Promise<void> {
  requireCan(actor, "documents_manage");
  await loadBooking(actor, input.reservationId);
  await addDocument(input.reservationId, actor.userId, input);
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.document_uploaded",
    entityType: "reservation",
    entityId: input.reservationId,
    after: { kind: input.kind },
  });
}

/** The buyer uploads a paper from their Purchases page. */
export async function buyerUploadDocument(
  buyerUserId: string,
  input: { reservationId: string; kind: DocumentKind; fileUrl: string; fileName: string },
): Promise<void> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(input.reservationId) || !buyerUserId) {
    throw new CrmError("Purchase not found", 404);
  }
  const row = (await Reservation.findOne({ _id: input.reservationId, buyerUserId })
    .select("developerId status")
    .lean()) as { developerId: string; status: string } | null;
  if (!row || !["confirmed", "sold"].includes(row.status))
    throw new CrmError("Purchase not found", 404);
  await addDocument(input.reservationId, buyerUserId, input);
  const { salesStaffWith } = await import("@/lib/crm/team");
  const staff = await salesStaffWith(row.developerId, "documents_manage");
  for (const userId of new Set([row.developerId, ...staff])) {
    await notifyUser(userId, {
      type: "crm:document",
      title: "Buyer sent a document",
      body: DOCUMENT_LABELS[input.kind],
      localize: (t) => ({
        title: t("Buyer sent a document"),
        body: t(DOCUMENT_LABELS[input.kind]),
      }),
      data: {
        eventId: `${input.reservationId}:doc:${input.kind}:${Date.now()}`,
        reservationId: input.reservationId,
      },
      link:
        userId === row.developerId
          ? `/dashboard/admin/sales/bookings/${input.reservationId}`
          : `/dashboard/caretaker/sales/bookings/${input.reservationId}`,
      channels: ["in-app"],
    });
  }
}

/** Staff mark a paper checked, or remove it (wrong file). */
export async function reviewSaleDocument(
  actor: CrmActor,
  input: { reservationId: string; fileUrl: string; action: "check" | "remove" },
): Promise<void> {
  requireCan(actor, "documents_manage");
  const row = await loadBooking(actor, input.reservationId);
  const result =
    input.action === "check"
      ? await Reservation.updateOne(
          {
            _id: row._id,
            documents: { $elemMatch: { fileKey: input.fileUrl, status: "uploaded" } },
          },
          {
            $set: {
              "documents.$.status": "checked",
              "documents.$.checkedByUserId": actor.userId,
              "documents.$.checkedAt": new Date(),
            },
          },
        )
      : await Reservation.updateOne(
          { _id: row._id },
          { $pull: { documents: { fileKey: input.fileUrl } } },
        );
  if ((result?.modifiedCount ?? 0) === 0) throw new CrmError("Document not found", 404);
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: `crm.document_${input.action === "check" ? "checked" : "removed"}`,
    entityType: "reservation",
    entityId: input.reservationId,
  });
}

/** Moves the conveyancing tracker on (or back), with a note. */
export async function setConveyancing(
  actor: CrmActor,
  input: { reservationId: string; stage: ConveyancingStage; note?: string },
): Promise<void> {
  requireCan(actor, "documents_manage");
  const row = await loadBooking(actor, input.reservationId);
  if (!["confirmed", "sold"].includes(row.status))
    throw new CrmError("This booking can't be changed now.", 409);
  if (!CONVEYANCING_STAGES.includes(input.stage)) throw new CrmError("Choose a step", 400);
  await Reservation.updateOne(
    { _id: row._id },
    {
      $set: { "conveyancing.stage": input.stage },
      $push: {
        "conveyancing.history": {
          stage: input.stage,
          at: new Date(),
          byUserId: actor.userId,
          note: input.note ?? "",
        },
      },
    },
  );
  if (row.buyerUserId) {
    const label = CONVEYANCING_LABELS[input.stage];
    await notifyUser(row.buyerUserId, {
      type: "crm:document",
      title: "Your sale agreement moved on",
      body: label,
      localize: (t) => ({ title: t("Your sale agreement moved on"), body: t(label) }),
      data: { eventId: `${input.reservationId}:conv:${input.stage}` },
      link: "/dashboard/member/purchases",
      channels: ["in-app", "email"],
    });
  }
}

// ------------------------------------------------------------------ the buyer's claim code

/** The code a buyer types on their Purchases page to link their account (made once). */
export async function claimCodeFor(actor: CrmActor, clientId: string): Promise<string> {
  await connectToDatabase();
  const client = (await SalesClient.findOne({ _id: clientId, developerId: actor.developerId })
    .select("claimCode userId")
    .lean()) as { claimCode?: string; userId?: string } | null;
  if (!client) throw new CrmError("Client not found", 404);
  if (client.claimCode) return client.claimCode;
  const code = randomBytes(6).toString("base64url").toUpperCase().replace(/[-_]/g, "7").slice(0, 8);
  await SalesClient.updateOne({ _id: clientId, claimCode: "" }, { $set: { claimCode: code } });
  return code;
}

// ------------------------------------------------------------------ PDFs

interface PdfContext {
  booking: {
    _id: unknown;
    developerId: string;
    developmentId: string;
    propertyId: string;
    unitId: string;
    clientId?: string;
    price: number;
    listPrice?: number;
    discountPercent?: number;
    depositAmount?: number;
    planType?: string;
    instalments: {
      number: number;
      label?: string;
      dueDate: Date;
      amount: number;
      paidAmount: number;
    }[];
    agreementDueAt?: Date | null;
    confirmedAt?: Date | null;
    demandNotes?: { number: string; at: Date; overdue: number; payBy: Date }[];
  };
  client: {
    name: string;
    phones?: string[];
    email?: string;
    taxPin?: string;
    address?: string;
    claimCode?: string;
  };
  project: { name: string; location?: string };
  unit: string;
}

async function pdfContext(developerId: string, reservationId: string): Promise<PdfContext> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(reservationId)) throw new CrmError("Booking not found", 404);
  const booking = (await Reservation.findOne({ _id: reservationId, developerId }).lean()) as
    | PdfContext["booking"]
    | null;
  if (!booking) throw new CrmError("Booking not found", 404);
  const [client, project, unit] = await Promise.all([
    booking.clientId && Types.ObjectId.isValid(booking.clientId)
      ? (SalesClient.findById(booking.clientId).lean() as Promise<PdfContext["client"] | null>)
      : Promise.resolve(null),
    Development.findById(booking.developmentId).select("name location").lean() as Promise<
      PdfContext["project"] | null
    >,
    Unit.findById(booking.unitId).select("name blockName").lean() as Promise<{
      name?: string;
      blockName?: string;
    } | null>,
  ]);
  return {
    booking,
    client: client ?? { name: "" },
    project: project ?? { name: "" },
    unit: [unit?.name, unit?.blockName].filter(Boolean).join(" · "),
  };
}

const kes = (value: number) =>
  `KES ${(Math.round(value * 100) / 100).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function toBlock(ctx: PdfContext) {
  return {
    name: ctx.client.name,
    lines: [
      ctx.client.phones?.[0] ?? "",
      ctx.client.email ?? "",
      ctx.client.taxPin ? `PIN ${ctx.client.taxPin}` : "",
      ctx.client.address ?? "",
    ].filter(Boolean),
  };
}

export type SalesDocumentKind =
  | "receipt"
  | "statement"
  | "offer_letter"
  | "schedule"
  | "demand_note";

/** Makes one PDF. `ref` is the receipt id or the demand note number where needed. */
export async function salesDocumentPdf(
  developerId: string,
  input: {
    reservationId: string;
    kind: SalesDocumentKind;
    ref?: string;
    language?: string | null;
    t: Translate;
  },
): Promise<{ filename: string; bytes: Uint8Array }> {
  const ctx = await pdfContext(developerId, input.reservationId);
  const t = input.t;
  const lang = (
    input.language === "sw" || input.language === "so" ? input.language : "en"
  ) as Language;
  const date = (d: Date | string) =>
    formatDateIn(lang, new Date(d), {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Africa/Nairobi",
    });
  const issuer = await issuerFor({ propertyId: ctx.booking.propertyId, ownerId: developerId });
  const about = {
    label: t("Home"),
    lines: [ctx.project.name, ctx.unit, ctx.project.location ?? ""].filter(Boolean),
  };
  let doc: SalesPdf;
  let filename: string;

  if (input.kind === "receipt") {
    if (!input.ref || !Types.ObjectId.isValid(input.ref))
      throw new CrmError("Receipt not found", 404);
    const receipt = (await SalesReceipt.findOne({
      _id: input.ref,
      developerId,
      reservationId: input.reservationId,
    }).lean()) as {
      kind: "receipt" | "credit_note" | "debit_note" | "refund";
      number: string;
      amount: number;
      paidOn: Date;
      method?: string;
      reference?: string;
      reason?: string;
      etimsNumber?: string;
      allocations?: { number: number; amount: number }[];
      voidedAt?: Date | null;
    } | null;
    if (!receipt) throw new CrmError("Receipt not found", 404);
    const titles = {
      receipt: "Receipt",
      credit_note: "Credit note",
      debit_note: "Debit note",
      refund: "Refund note",
    };
    doc = {
      title: t(titles[receipt.kind]),
      number: receipt.number,
      date: date(receipt.paidOn),
      to: toBlock(ctx),
      about,
      facts: [
        ...(receipt.method ? [{ label: t("Paid by"), value: receipt.method }] : []),
        ...(receipt.reference ? [{ label: t("Reference"), value: receipt.reference }] : []),
        ...(receipt.etimsNumber ? [{ label: "eTIMS", value: receipt.etimsNumber }] : []),
        ...(receipt.reason ? [{ label: t("Reason"), value: receipt.reason }] : []),
      ],
      table: receipt.allocations?.length
        ? {
            columns: [
              { label: t("Payment"), width: 3 },
              { label: t("Amount"), right: true, width: 1 },
            ],
            rows: receipt.allocations.map((a) => {
              const row = ctx.booking.instalments.find((i) => i.number === a.number);
              const name =
                row?.label ||
                (a.number === 0 ? t("Deposit") : t("Instalment {n}", { n: String(a.number) }));
              return [name, kes(a.amount)];
            }),
          }
        : undefined,
      totals: [
        { label: t("Total"), value: kes(receipt.amount), strong: true },
        { label: t("Still to pay"), value: kes(owedOn(ctx.booking.instalments)) },
      ],
      closing: receipt.voidedAt ? [t("This document was cancelled.")] : [],
    };
    filename = `${receipt.number}.pdf`;
  } else if (input.kind === "statement") {
    const statement = await statementOf(developerId, input.reservationId);
    doc = {
      title: t("Statement"),
      number: "",
      date: date(new Date()),
      to: toBlock(ctx),
      about,
      table: {
        columns: [
          { label: t("Date"), width: 1.3 },
          { label: t("Details"), width: 3 },
          { label: t("Charge"), right: true, width: 1.4 },
          { label: t("Paid"), right: true, width: 1.4 },
          { label: t("Balance"), right: true, width: 1.5 },
        ],
        rows: statement.lines.map((l) => [
          date(l.date),
          [l.number, t(l.text)].filter(Boolean).join(" "),
          l.charge ? kes(l.charge) : "",
          l.payment ? kes(l.payment) : "",
          kes(l.balance),
        ]),
      },
      totals: [
        { label: t("Price"), value: kes(statement.price) },
        { label: t("Paid"), value: kes(statement.paid) },
        { label: t("Overdue"), value: kes(statement.overdue) },
        { label: t("Still to pay"), value: kes(statement.owed), strong: true },
      ],
    };
    filename = `statement-${String(ctx.booking._id).slice(-6)}.pdf`;
  } else if (input.kind === "schedule" || input.kind === "offer_letter") {
    const plan = PLAN_LABELS[(ctx.booking.planType as PlanType) ?? "instalments"] ?? "";
    const table = {
      columns: [
        { label: t("Payment"), width: 3 },
        { label: t("Due"), width: 1.5 },
        { label: t("Amount"), right: true, width: 1.5 },
      ],
      rows: ctx.booking.instalments.map((i) => [
        i.label
          ? t(i.label)
          : i.number === 0
            ? t("Deposit")
            : t("Instalment {n}", { n: String(i.number) }),
        date(i.dueDate),
        kes(i.amount),
      ]),
    };
    if (input.kind === "schedule") {
      doc = {
        title: t("Payment schedule"),
        number: "",
        date: date(new Date()),
        to: toBlock(ctx),
        about,
        facts: [{ label: t("Plan"), value: t(plan) }],
        table,
        totals: [{ label: t("Price"), value: kes(ctx.booking.price), strong: true }],
      };
      filename = `schedule-${String(ctx.booking._id).slice(-6)}.pdf`;
    } else {
      const counter = (await SalesCounter.findOneAndUpdate(
        { developerId, key: `offer:${String(ctx.booking._id)}` },
        { $setOnInsert: { value: 1 } },
        { upsert: true, new: true },
      ).lean()) as { value: number };
      const discount = ctx.booking.discountPercent ?? 0;
      doc = {
        title: t("Offer letter"),
        number: `OFR-${String(ctx.booking._id).slice(-6).toUpperCase()}-${counter.value}`,
        date: date(ctx.booking.confirmedAt ?? new Date()),
        to: toBlock(ctx),
        about,
        paragraphs: [
          t("Dear {name},", { name: ctx.client.name }),
          t("We are pleased to offer you {home} in {project} on the terms below.", {
            home: ctx.unit,
            project: ctx.project.name,
          }),
        ],
        facts: [
          { label: t("List price"), value: kes(ctx.booking.listPrice || ctx.booking.price) },
          ...(discount > 0 ? [{ label: t("Discount"), value: `${discount}%` }] : []),
          { label: t("Price"), value: kes(ctx.booking.price) },
          { label: t("Booking deposit"), value: kes(ctx.booking.depositAmount ?? 0) },
          { label: t("Plan"), value: t(plan) },
          ...(ctx.booking.agreementDueAt
            ? [{ label: t("Sign the sale agreement by"), value: date(ctx.booking.agreementDueAt) }]
            : []),
          ...(ctx.client.claimCode
            ? [{ label: t("Your buyer code"), value: ctx.client.claimCode }]
            : []),
        ],
        table,
        closing: [
          t(
            "Payments are made to the developer directly; keep every reference. This offer becomes binding when the sale agreement is signed.",
          ),
          ...(ctx.client.claimCode
            ? [
                t(
                  "Open a free member account and enter your buyer code on the Purchases page to follow your payments and documents.",
                ),
              ]
            : []),
        ],
        signatures: [t("For the developer"), t("Buyer")],
      };
      filename = `offer-letter-${String(ctx.booking._id).slice(-6)}.pdf`;
    }
  } else {
    const note = (ctx.booking.demandNotes ?? []).find((n) => n.number === input.ref);
    if (!note) throw new CrmError("Demand note not found", 404);
    doc = {
      title: t("Demand note"),
      number: note.number,
      date: date(note.at),
      to: toBlock(ctx),
      about,
      paragraphs: [
        t("Dear {name},", { name: ctx.client.name }),
        t("Our records show {amount} overdue on your home. Please pay it by {date}.", {
          amount: kes(note.overdue),
          date: date(note.payBy),
        }),
      ],
      table: {
        columns: [
          { label: t("Payment"), width: 3 },
          { label: t("Was due"), width: 1.5 },
          { label: t("Overdue"), right: true, width: 1.5 },
        ],
        rows: ctx.booking.instalments
          .filter((i) => i.amount - i.paidAmount > 0.009 && new Date(i.dueDate) < new Date(note.at))
          .map((i) => [
            i.label
              ? t(i.label)
              : i.number === 0
                ? t("Deposit")
                : t("Instalment {n}", { n: String(i.number) }),
            date(i.dueDate),
            kes(i.amount - i.paidAmount),
          ]),
      },
      totals: [{ label: t("Overdue"), value: kes(note.overdue), strong: true }],
      closing: [t("If you have already paid, send us the reference and ignore this note.")],
    };
    filename = `${note.number}.pdf`;
  }
  return { filename, bytes: await renderSalesPdf(doc, issuer, t, BRAND.name) };
}

/** Finance sends a demand note for what is overdue (emailed with the PDF when there is an email). */
export async function sendDemandNote(
  actor: CrmActor,
  input: { reservationId: string; payByDays: number },
): Promise<{ number: string }> {
  requireCan(actor, "payments_record");
  const row = await loadBooking(actor, input.reservationId);
  const statement = await statementOf(actor.developerId, input.reservationId);
  if (statement.overdue <= 0.009) throw new CrmError("Nothing is overdue on this booking.", 409);
  const counter = (await SalesCounter.findOneAndUpdate(
    { developerId: actor.developerId, key: "demand_note" },
    { $inc: { value: 1 } },
    { upsert: true, new: true },
  ).lean()) as { value: number };
  const number = `DMN-${String(counter.value).padStart(6, "0")}`;
  const now = new Date();
  const payBy = new Date(now.getTime() + Math.max(1, input.payByDays) * 86_400_000);
  await Reservation.updateOne(
    { _id: row._id },
    {
      $push: {
        demandNotes: { number, at: now, overdue: statement.overdue, payBy, byUserId: actor.userId },
      },
    },
  );
  const { plainText } = await import("@/lib/i18n/plain");
  const pdf = await salesDocumentPdf(actor.developerId, {
    reservationId: input.reservationId,
    kind: "demand_note",
    ref: number,
    t: plainText,
  });
  const client = (await SalesClient.findById(row.clientId).select("email name").lean()) as {
    email?: string;
    name?: string;
  } | null;
  if (row.buyerUserId) {
    await notifyUser(row.buyerUserId, {
      type: "crm:payment",
      title: "Demand note",
      body: `${statement.overdue.toLocaleString("en-KE")} KES is overdue on your home.`,
      localize: (tt) => ({
        title: tt("Demand note"),
        body: tt("{amount} KES is overdue on your home.", {
          amount: statement.overdue.toLocaleString("en-KE"),
        }),
      }),
      data: { eventId: `${input.reservationId}:${number}` },
      link: "/dashboard/member/purchases",
      channels: ["in-app", "email"],
      attachments: [
        { filename: pdf.filename, content: Buffer.from(pdf.bytes), contentType: "application/pdf" },
      ],
    });
  } else if (client?.email) {
    const { sendEmail } = await import("@/lib/email");
    await sendEmail({
      to: client.email,
      subject: `Demand note ${number}`,
      html: `<p>Dear ${(client.name ?? "").replace(/[<>&"]/g, "")},</p><p>Please find the demand note attached.</p>`,
      text: `Dear ${client.name ?? ""},\n\nPlease find the demand note attached.`,
      attachments: [
        { filename: pdf.filename, content: Buffer.from(pdf.bytes), contentType: "application/pdf" },
      ],
    });
  }
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.demand_note",
    entityType: "reservation",
    entityId: input.reservationId,
    after: { number, overdue: statement.overdue },
  });
  return { number };
}
