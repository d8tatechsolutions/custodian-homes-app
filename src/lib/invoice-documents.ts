import { BRAND } from "@/lib/brand";
import { currencyOf, formatMoney } from "@/lib/currency";

import type { Language } from "@/lib/i18n";
import { translatorFor } from "@/lib/i18n";
import { formatDateIn } from "@/lib/i18n/dates";
import type { Translate } from "@/lib/i18n/plain";
import { type PdfDocumentData, type PdfIssuer, renderPdf } from "@/lib/invoice-pdf";
import { connectToDatabase } from "@/lib/mongoose";
import { isUploadedFileUrl } from "@/lib/upload-rules";
import { Invoice } from "@/models/Invoice";
import { InvoicePayment } from "@/models/InvoicePayment";
import { ManagerAppointment } from "@/models/ManagerAppointment";
import { Property } from "@/models/Property";
import { Tenant } from "@/models/Tenant";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

/**
 * Gathers what a PDF invoice or receipt shows (client decision INV-9): the
 * issuer is the property's manager while one is appointed, otherwise the
 * owner, with the details and logo they set in Settings → Invoice details.
 */

const LINE_WORD: Record<string, string> = {
  late_fee: "Late fee",
  water: "Water",
  brought_forward: "Brought forward",
  other: "Other",
};
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export interface InvoiceForDocument {
  _id: unknown;
  /** Missing = KES. */
  currency?: string;
  invoiceNumber?: string;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  unitId?: string;
  period: string;
  amountDue: number;
  amountPaid?: number;
  status: string;
  dueDate: Date;
  issuedAt?: Date | null;
  rentAmount?: number;
  serviceChargeAmount?: number;
  rentIncludesServiceCharge?: boolean;
  depositAmount?: number;
  kind?: string;
  lines?: Array<{ kind: string; label: string; amount: number }>;
  broughtForward?: number;
  partMonth?: { days: number; ofDays: number } | null;
}

/** PNG or JPEG bytes of an uploaded logo; null for anything else or on any failure. */
async function fetchLogo(url: string): Promise<PdfIssuer["logo"]> {
  if (!url || !isUploadedFileUrl(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_LOGO_BYTES) return null;
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return { bytes, type: "png" };
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return { bytes, type: "jpg" };
    return null;
  } catch {
    return null;
  }
}

export async function issuerFor(property: { propertyId: string; ownerId: string }) {
  const appointment = (await ManagerAppointment.findOne({
    propertyId: property.propertyId,
    status: "active",
  })
    .select("managerUserId")
    .lean()) as { managerUserId?: string } | null;
  const userId = appointment?.managerUserId || property.ownerId;
  const user = (await User.findById(userId).select("name email phone invoiceProfile").lean()) as {
    name?: string;
    email?: string;
    phone?: string;
    invoiceProfile?: Partial<Record<string, string>>;
  } | null;
  const profile = user?.invoiceProfile ?? {};
  return {
    name: profile.businessName || user?.name || BRAND.name,
    address: profile.address || "",
    phone: profile.phone || "",
    email: profile.email || "",
    taxPin: profile.taxPin || "",
    logo: await fetchLogo(profile.logoUrl || ""),
  } satisfies PdfIssuer;
}

async function homeLabel(invoice: { propertyId: string; unitId?: string }) {
  const [property, unit] = await Promise.all([
    Property.findById(invoice.propertyId).select("title").lean() as Promise<{
      title?: string;
    } | null>,
    invoice.unitId
      ? (Unit.findById(invoice.unitId).select("name").lean() as Promise<{ name?: string } | null>)
      : Promise.resolve(null),
  ]);
  return [unit?.name, property?.title].filter(Boolean).join(", ");
}

const monthOf = (language: Language, period: string) =>
  formatDateIn(language, new Date(`${period}-15T12:00:00.000Z`), {
    month: "long",
    year: "numeric",
  });
const dayOf = (language: Language, date: Date | string) =>
  formatDateIn(language, new Date(date), { year: "numeric", month: "short", day: "numeric" });

/** The invoice's lines as shown on paper (rent, service charge, deposit, extras). */
export function invoiceLines(invoice: InvoiceForDocument, t: Translate) {
  const lines: Array<{ label: string; amount: string }> = [];
  const extras = (invoice.lines ?? []).reduce((sum, l) => sum + l.amount, 0);
  const deposit = invoice.depositAmount ?? 0;
  const service = invoice.serviceChargeAmount ?? 0;
  const rent = invoice.rentAmount ?? Math.max(0, invoice.amountDue - service - deposit - extras);
  const rentLabel = invoice.partMonth
    ? t("Rent (part month: {days} of {total} days)", {
        days: String(invoice.partMonth.days),
        total: String(invoice.partMonth.ofDays),
      })
    : t("Rent");
  lines.push({ label: rentLabel, amount: formatMoney(rent, invoice.currency) });
  if (service > 0)
    lines.push({ label: t("Service charge"), amount: formatMoney(service, invoice.currency) });
  if (deposit > 0)
    lines.push({ label: t("Deposit"), amount: formatMoney(deposit, invoice.currency) });
  for (const line of invoice.lines ?? []) {
    lines.push({
      label: t(LINE_WORD[line.kind] ?? line.label),
      amount: formatMoney(line.amount, invoice.currency),
    });
  }
  return lines;
}

/** INV-9: an invoice as a PDF, in the reader's language. */
export async function invoicePdf(invoice: InvoiceForDocument, language: Language) {
  await connectToDatabase();
  const t = translatorFor(language);
  const [issuer, tenant, home] = await Promise.all([
    issuerFor(invoice),
    Tenant.findById(invoice.tenantId).select("name").lean() as Promise<{ name?: string } | null>,
    homeLabel(invoice),
  ]);
  const paid = invoice.amountPaid ?? 0;
  const balance = Math.max(0, invoice.amountDue - paid);
  const extra = [{ label: t("Paid so far"), value: formatMoney(paid, invoice.currency) }];
  extra.push({ label: t("Balance"), value: formatMoney(balance, invoice.currency) });
  if ((invoice.broughtForward ?? 0) > 0) {
    extra.push({
      label: t("Still unpaid from earlier months"),
      value: formatMoney(invoice.broughtForward ?? 0, invoice.currency),
    });
  }
  const data: PdfDocumentData = {
    kind: "invoice",
    number: invoice.invoiceNumber || t("Draft"),
    date: dayOf(language, invoice.issuedAt ?? new Date()),
    period: monthOf(language, invoice.period),
    tenantName: tenant?.name ?? "",
    homeLabel: home,
    dueDate: dayOf(language, invoice.dueDate),
    lines: invoiceLines(invoice, t),
    total: { label: t("Total"), amount: formatMoney(invoice.amountDue, invoice.currency) },
    extra,
    note: t("Pay in the app under Payments, or as your landlord tells you. Thank you."),
  };
  return renderPdf(data, issuer, t, BRAND.name);
}

/** INV-9 / PAY-4: one payment's receipt as a PDF. */
export async function receiptPdf(paymentId: string, language: Language) {
  await connectToDatabase();
  const payment = (await InvoicePayment.findById(paymentId).lean()) as {
    _id: unknown;
    invoiceId: string;
    amount: number;
    method: string;
    reference?: string;
    paidOn: Date;
    status: string;
    receiptNumber?: string;
    fx?: { paidCurrency: string; paidAmount: number; rate: number; at?: Date } | null;
  } | null;
  if (!payment || payment.status !== "recorded") return null;
  const invoice = (await Invoice.findById(payment.invoiceId).lean()) as InvoiceForDocument | null;
  if (!invoice) return null;
  const t = translatorFor(language);
  const [issuer, tenant, home] = await Promise.all([
    issuerFor(invoice),
    Tenant.findById(invoice.tenantId).select("name").lean() as Promise<{ name?: string } | null>,
    homeLabel(invoice),
  ]);
  const extra = [
    { label: t("Invoice"), value: invoice.invoiceNumber ?? "" },
    { label: t("Paid by"), value: t(payment.method) },
  ];
  if (payment.reference) extra.push({ label: t("Reference"), value: payment.reference });
  // Paid in another currency: what was paid and the rate, frozen at payment.
  if (payment.fx?.paidCurrency) {
    extra.push({
      label: t("Paid in {currency}", { currency: payment.fx.paidCurrency }),
      value: t("{amount} at 1 {from} = {rate} {to}", {
        amount: formatMoney(payment.fx.paidAmount, payment.fx.paidCurrency),
        from: currencyOf(invoice.currency),
        rate: payment.fx.rate >= 1 ? payment.fx.rate.toFixed(4) : payment.fx.rate.toPrecision(4),
        to: payment.fx.paidCurrency,
      }),
    });
  }
  extra.push({
    label: t("Still to pay on this invoice"),
    value: formatMoney(
      Math.max(0, invoice.amountDue - (invoice.amountPaid ?? 0)),
      invoice.currency,
    ),
  });
  const data: PdfDocumentData = {
    kind: "receipt",
    number: payment.receiptNumber || String(payment._id),
    date: dayOf(language, payment.paidOn),
    period: monthOf(language, invoice.period),
    tenantName: tenant?.name ?? "",
    homeLabel: home,
    lines: [
      { label: t("Payment received"), amount: formatMoney(payment.amount, invoice.currency) },
    ],
    total: { label: t("Received"), amount: formatMoney(payment.amount, invoice.currency) },
    extra,
    note: t("Thank you for your payment."),
  };
  return { invoice, bytes: await renderPdf(data, issuer, t, BRAND.name) };
}
