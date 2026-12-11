import { after } from "next/server";
import { formatMoney } from "@/lib/currency";

import { isLanguage, type Language } from "@/lib/i18n";
import { type InvoiceForDocument, invoicePdf, receiptPdf } from "@/lib/invoice-documents";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { Invoice } from "@/models/Invoice";
import { InvoicePayment } from "@/models/InvoicePayment";
import { Tenant } from "@/models/Tenant";
import { User } from "@/models/User";

/**
 * Emailing PDF invoices and receipts (client decision INV-9, 2026-12-03).
 * A newly issued invoice is queued (`emailQueued`) and sent by
 * `runQueuedInvoiceEmails`: right after the request that issued it, and by the
 * daily run for anything left. A receipt goes as soon as a payment counts.
 * Each is claimed before sending, so nobody gets the same email twice.
 * Invoices made before this existed are never queued.
 */

async function tenantAccount(tenantId: string) {
  const tenant = (await Tenant.findById(tenantId).select("userId").lean()) as {
    userId?: string;
  } | null;
  if (!tenant?.userId) return null;
  const user = (await User.findById(tenant.userId).select("settings.language").lean()) as {
    settings?: { language?: string };
  } | null;
  const language: Language = isLanguage(user?.settings?.language)
    ? (user?.settings?.language as Language)
    : "en";
  return { userId: tenant.userId, language };
}

/** Runs `job` once the response is sent, or at once outside a request (cron, tests). */
export function soon(job: () => Promise<unknown>): void {
  const run = () => job().catch((error) => console.error("[document-emails]", error));
  try {
    after(run);
  } catch {
    void run();
  }
}

export async function sendInvoiceEmail(invoiceId: string): Promise<boolean> {
  await connectToDatabase();
  const claimed = await Invoice.updateOne(
    { _id: invoiceId, emailQueued: true },
    { $set: { emailQueued: false, emailedAt: new Date() } },
  );
  if ((claimed?.modifiedCount ?? 0) === 0) return false;
  const invoice = (await Invoice.findById(invoiceId).lean()) as
    | (InvoiceForDocument & { status: string })
    | null;
  if (!invoice || invoice.status === "draft" || invoice.status === "void") return false;
  const account = await tenantAccount(invoice.tenantId);
  if (!account) return false;
  const bytes = await invoicePdf(invoice, account.language);
  const params = {
    number: invoice.invoiceNumber ?? "",
    amount: formatMoney(invoice.amountDue, invoice.currency),
    date: new Date(invoice.dueDate).toISOString().slice(0, 10),
  };
  const body = "Invoice {number} for {amount} is due on {date}. The PDF is attached.";
  await notifyUser(account.userId, {
    type: "invoice:issued",
    title: "New invoice",
    body: body
      .replace("{number}", params.number)
      .replace("{amount}", params.amount)
      .replace("{date}", params.date),
    localize: (t) => ({ title: t("New invoice"), body: t(body, params) }),
    data: { eventId: `${invoiceId}:issued` },
    link: "/dashboard/tenant/payments",
    channels: ["in-app", "email"],
    attachments: [
      {
        filename: `invoice-${params.number || invoiceId}.pdf`,
        content: Buffer.from(bytes),
        contentType: "application/pdf",
      },
    ],
  });
  return true;
}

/** Sends queued invoice emails until the time budget runs out. */
export async function runQueuedInvoiceEmails(
  budgetMs = 20_000,
): Promise<{ sent: number; left: boolean }> {
  await connectToDatabase();
  const started = Date.now();
  let sent = 0;
  for (;;) {
    const batch = (await Invoice.find({ emailQueued: true })
      .select("_id")
      .sort({ _id: 1 })
      .limit(50)
      .lean()) as Array<{ _id: unknown }>;
    if (batch.length === 0) return { sent, left: false };
    for (const row of batch) {
      if (Date.now() - started > budgetMs) return { sent, left: true };
      try {
        if (await sendInvoiceEmail(String(row._id))) sent += 1;
      } catch (error) {
        console.error(`[document-emails] invoice ${String(row._id)}`, error);
      }
    }
  }
}

/** INV-9 / PAY-4: a payment's receipt, emailed once it counts. */
export async function sendReceiptEmail(paymentId: string): Promise<boolean> {
  await connectToDatabase();
  const claimed = await InvoicePayment.updateOne(
    { _id: paymentId, status: "recorded", receiptEmailedAt: null },
    { $set: { receiptEmailedAt: new Date() } },
  );
  if ((claimed?.modifiedCount ?? 0) === 0) return false;
  const payment = (await InvoicePayment.findById(paymentId)
    .select("tenantId amount currency receiptNumber")
    .lean()) as {
    tenantId: string;
    amount: number;
    currency?: string;
    receiptNumber?: string;
  } | null;
  if (!payment) return false;
  const account = await tenantAccount(payment.tenantId);
  if (!account) return false;
  const result = await receiptPdf(paymentId, account.language);
  if (!result) return false;
  const params = {
    amount: formatMoney(payment.amount, payment.currency),
    number: payment.receiptNumber ?? "",
  };
  const body = "We received {amount}. Your receipt {number} is attached.";
  await notifyUser(account.userId, {
    type: "invoice:receipt",
    title: "Payment received",
    body: body.replace("{amount}", params.amount).replace("{number}", params.number),
    localize: (t) => ({ title: t("Payment received"), body: t(body, params) }),
    data: { eventId: `${paymentId}:receipt` },
    link: "/dashboard/tenant/payments",
    channels: ["in-app", "email"],
    attachments: [
      {
        filename: `receipt-${params.number || paymentId}.pdf`,
        content: Buffer.from(result.bytes),
        contentType: "application/pdf",
      },
    ],
  });
  return true;
}
