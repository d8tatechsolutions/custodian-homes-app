import { accrueCommissionForSettledInvoice } from "@/lib/commission";
import {
  codeAmount,
  currencyFilter,
  currencyOf,
  DEFAULT_CURRENCY,
  inCurrency,
} from "@/lib/currency";
import { sendReceiptEmail, soon } from "@/lib/document-emails";
import { ISSUED_INVOICE_STATUS, OPEN_INVOICE_STATUSES } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyInvoicePaid, notifyUser } from "@/lib/notifications";
import { Invoice } from "@/models/Invoice";
import { InvoicePayment, TenantCredit } from "@/models/InvoicePayment";
import { ManagerAppointment } from "@/models/ManagerAppointment";

/**
 * The payment ledger (client decisions 2026-12-03):
 * - PAY-4: every payment is its own record with a receipt number;
 * - PAY-2: cash a caretaker records waits for the owner or manager to confirm,
 *   and cash always needs a receipt number;
 * - PAY-3: a payment is never dated before the invoice, nor in the future;
 * - PAY-6: the owner or manager can reverse a payment, with a reason;
 * - PAY-1: an online payment of the wrong amount is applied (a part payment,
 *   or in full with the rest kept as credit) and flagged for review.
 * The invoice keeps the running total (`amountPaid`) for every existing reader.
 */

export class PaymentRecordError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "PaymentRecordError";
  }
}

export interface LedgerActor {
  userId: string;
  role: string;
}

export interface InvoiceForPayment {
  _id: unknown;
  invoiceNumber?: string;
  status: string;
  amountDue: number;
  amountPaid?: number;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  period?: string;
  issuedAt?: Date | null;
  createdAt?: Date;
  /** Missing on records from before currencies: KES. */
  currency?: string;
}

/**
 * Mongo filter for one currency. Records from before currencies have no
 * `currency` field and are KES.
 */
export { currencyFilter };

const MONEY = (value: number) => Math.round(value * 100) / 100;
const DAY_MS = 86_400_000;

function isOpen(status: string) {
  return (OPEN_INVOICE_STATUSES as readonly string[]).includes(status);
}

/** The first instant a payment may be dated: the start of the invoice's issue day. */
export function earliestPaymentDate(invoice: {
  issuedAt?: Date | null;
  createdAt?: Date;
}): Date | null {
  const from = invoice.issuedAt ?? invoice.createdAt;
  if (!from) return null;
  const d = new Date(from);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function checkPaymentDate(
  invoice: { issuedAt?: Date | null; createdAt?: Date },
  paidOn: Date,
  now = new Date(),
): string | null {
  if (Number.isNaN(paidOn.getTime())) return "Enter the date it was paid";
  if (paidOn.getTime() > now.getTime() + 60_000) return "A payment can't be dated in the future";
  const earliest = earliestPaymentDate(invoice);
  if (earliest && paidOn.getTime() < earliest.getTime()) {
    return "A payment can't be dated before the invoice";
  }
  return null;
}

async function nextReceiptNumber(invoice: InvoiceForPayment): Promise<string> {
  const count = await InvoicePayment.countDocuments({ invoiceId: String(invoice._id) });
  const base = invoice.invoiceNumber || `INV-${String(invoice._id).slice(-6).toUpperCase()}`;
  return `${base}-R${count + 1}`;
}

/**
 * Adds `amount` to the invoice's paid total, guarded against a concurrent
 * writer. Returns the updated invoice, or null when it changed under us.
 */
async function addToInvoice(
  invoice: InvoiceForPayment,
  amount: number,
  paidOn: Date,
  by: LedgerActor,
  method: string,
): Promise<(InvoiceForPayment & { status: string }) | null> {
  const before = invoice.amountPaid ?? 0;
  const after = MONEY(before + amount);
  const paid = after >= invoice.amountDue - 0.001;
  return (await Invoice.findOneAndUpdate(
    { _id: invoice._id, status: { $in: [...OPEN_INVOICE_STATUSES] }, amountPaid: before },
    {
      $set: {
        amountPaid: Math.min(after, invoice.amountDue),
        status: paid ? "paid" : isOpen(invoice.status) ? invoice.status : ISSUED_INVOICE_STATUS,
        paidAt: paidOn,
        paidBy: by.userId,
        paidByRole: by.role,
        method,
      },
    },
    { returnDocument: "after", runValidators: true },
  ).lean()) as (InvoiceForPayment & { status: string }) | null;
}

async function afterSettled(invoice: InvoiceForPayment & { status: string }) {
  if (invoice.status !== "paid") return;
  // A paid move-in invoice moves the tenant in (decision TEN-1).
  if ((invoice as { kind?: string }).kind === "move_in") {
    try {
      const { completeMoveIn } = await import("@/lib/move-in");
      await completeMoveIn(invoice as never);
    } catch (error) {
      console.error(`[move-in] could not move in invoice=${String(invoice._id)}`, error);
    }
  }
  try {
    await notifyInvoicePaid(invoice as never);
  } catch (error) {
    console.warn(`[payments] paid notice failed invoice=${String(invoice._id)}`, error);
  }
  try {
    await accrueCommissionForSettledInvoice(invoice as never);
  } catch (error) {
    console.warn(`[commission] accrual failed invoice=${String(invoice._id)}`, error);
  }
}

/** The owner and, when there is one, the property's manager: who confirms and reviews. */
async function reviewersFor(invoice: { ownerId: string; propertyId: string }): Promise<string[]> {
  const appointment = (await ManagerAppointment.findOne({
    propertyId: invoice.propertyId,
    status: "active",
  })
    .select("managerUserId")
    .lean()) as { managerUserId?: string } | null;
  return [...new Set([invoice.ownerId, appointment?.managerUserId ?? ""].filter(Boolean))];
}

export interface ManualPaymentInput {
  invoice: InvoiceForPayment;
  actor: LedgerActor;
  amount?: number;
  paidOn?: Date;
  method?: string;
  reference?: string;
  notes?: string;
}

/**
 * Staff record a payment. Caretakers' entries wait for confirmation; everyone
 * else's count at once.
 */
export async function recordManualPayment(input: ManualPaymentInput): Promise<{
  paymentId: string;
  pendingConfirmation: boolean;
  invoice: InvoiceForPayment & { status: string };
}> {
  await connectToDatabase();
  const { invoice, actor } = input;
  if (!isOpen(invoice.status)) {
    throw new PaymentRecordError(
      invoice.status === "paid"
        ? "Invoice is already paid"
        : invoice.status === "draft"
          ? "Issue the draft before recording a payment"
          : "Invoice is void",
      409,
    );
  }
  const remaining = MONEY(invoice.amountDue - (invoice.amountPaid ?? 0));
  const amount = MONEY(input.amount ?? remaining);
  if (amount <= 0) throw new PaymentRecordError("Enter the amount", 400);
  if (amount > remaining + 0.001) {
    throw new PaymentRecordError("Amount exceeds the outstanding balance", 400);
  }
  const paidOn = input.paidOn ?? new Date();
  const dateProblem = checkPaymentDate(invoice, paidOn);
  if (dateProblem) throw new PaymentRecordError(dateProblem, 400);
  const method = input.method || "Other";
  const reference = (input.reference ?? "").trim();
  if (method === "Cash" && !reference) {
    throw new PaymentRecordError("Enter the receipt number for a cash payment", 400);
  }

  const pendingConfirmation = actor.role === "caretaker";
  const receiptNumber = await nextReceiptNumber(invoice);
  if (pendingConfirmation) {
    const created = (await InvoicePayment.create({
      currency: currencyOf(invoice.currency),
      invoiceId: String(invoice._id),
      tenantId: invoice.tenantId,
      propertyId: invoice.propertyId,
      ownerId: invoice.ownerId,
      amount,
      method,
      reference,
      notes: input.notes ?? "",
      paidOn,
      source: "manual",
      status: "pending_confirmation",
      receiptNumber,
      recordedByUserId: actor.userId,
      recordedByRole: actor.role,
    })) as { _id: unknown };
    for (const reviewer of await reviewersFor(invoice)) {
      await notifyUser(reviewer, {
        type: "invoice:payment-review",
        title: "Cash payment to confirm",
        body: `A caretaker recorded ${codeAmount(amount, invoice.currency)} in cash (receipt ${reference}). Confirm it so it counts.`,
        localize: (t) => ({
          title: t("Cash payment to confirm"),
          body: inCurrency(
            t(
              "A caretaker recorded KES {amount} in cash (receipt {receipt}). Confirm it so it counts.",
              { amount: amount.toLocaleString("en-KE"), receipt: reference },
            ),
            invoice.currency,
          ),
        }),
        data: { eventId: `${String(created._id)}:pending`, invoicePaymentId: String(created._id) },
        link: "/dashboard/admin/accounting",
        channels: ["in-app"],
      });
    }
    return { paymentId: String(created._id), pendingConfirmation: true, invoice };
  }

  const updated = await addToInvoice(invoice, amount, paidOn, actor, method);
  if (!updated) throw new PaymentRecordError("Invoice was updated by another request", 409);
  const created = (await InvoicePayment.create({
    currency: currencyOf(invoice.currency),
    invoiceId: String(invoice._id),
    tenantId: invoice.tenantId,
    propertyId: invoice.propertyId,
    ownerId: invoice.ownerId,
    amount,
    method,
    reference,
    notes: input.notes ?? "",
    paidOn,
    source: "manual",
    status: "recorded",
    receiptNumber,
    recordedByUserId: actor.userId,
    recordedByRole: actor.role,
  })) as { _id: unknown };
  await afterSettled(updated);
  emailReceipt(String(created._id));
  return { paymentId: String(created._id), pendingConfirmation: false, invoice: updated };
}

async function loadEntry(id: string) {
  await connectToDatabase();
  const entry = (await InvoicePayment.findById(id).lean()) as {
    _id: unknown;
    invoiceId: string;
    amount: number;
    status: string;
    method: string;
    paidOn: Date;
    recordedByUserId: string;
  } | null;
  if (!entry) throw new PaymentRecordError("Payment not found", 404);
  return entry;
}

/** The owner, manager or custodian confirms a caretaker's cash entry: it counts now. */
export async function confirmPendingPayment(id: string, actor: LedgerActor) {
  if (actor.role === "caretaker") {
    throw new PaymentRecordError("A caretaker's cash is confirmed by the owner or manager", 403);
  }
  const entry = await loadEntry(id);
  if (entry.status !== "pending_confirmation") {
    throw new PaymentRecordError("This payment is not waiting for confirmation", 409);
  }
  const invoice = (await Invoice.findById(entry.invoiceId).lean()) as InvoiceForPayment | null;
  if (!invoice) throw new PaymentRecordError("Invoice not found", 404);
  const remaining = MONEY(invoice.amountDue - (invoice.amountPaid ?? 0));
  if (!isOpen(invoice.status) || entry.amount > remaining + 0.001) {
    throw new PaymentRecordError(
      "The invoice no longer owes this much. Decline this entry instead.",
      409,
    );
  }
  const claimed = await InvoicePayment.updateOne(
    { _id: entry._id, status: "pending_confirmation" },
    { $set: { status: "recorded", confirmedByUserId: actor.userId, confirmedAt: new Date() } },
  );
  if ((claimed?.modifiedCount ?? 0) === 0) {
    throw new PaymentRecordError("This payment is not waiting for confirmation", 409);
  }
  const updated = await addToInvoice(
    invoice,
    entry.amount,
    new Date(entry.paidOn),
    actor,
    entry.method,
  );
  if (!updated) {
    await InvoicePayment.updateOne(
      { _id: entry._id },
      { $set: { status: "pending_confirmation", confirmedByUserId: "", confirmedAt: null } },
    );
    throw new PaymentRecordError("Invoice was updated by another request. Try again.", 409);
  }
  await afterSettled(updated);
  emailReceipt(String(entry._id));
  return updated;
}

export async function declinePendingPayment(id: string, actor: LedgerActor, reason: string) {
  if (actor.role === "caretaker") {
    throw new PaymentRecordError("A caretaker's cash is confirmed by the owner or manager", 403);
  }
  const entry = await loadEntry(id);
  const result = await InvoicePayment.updateOne(
    { _id: entry._id, status: "pending_confirmation" },
    {
      $set: {
        status: "declined",
        reversedByUserId: actor.userId,
        reversedAt: new Date(),
        reversalReason: reason,
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new PaymentRecordError("This payment is not waiting for confirmation", 409);
  }
}

/**
 * PAY-6: the owner or property manager (owner accounts) or the system
 * administrator reverses a payment recorded by mistake, with a reason. The
 * invoice owes the amount again; the entry stays in the history.
 */
export async function reversePayment(id: string, actor: LedgerActor, reason: string) {
  if (actor.role !== "admin" && actor.role !== "system-admin") {
    throw new PaymentRecordError(
      "Only the owner or the property manager can reverse a payment",
      403,
    );
  }
  const entry = await loadEntry(id);
  if (entry.status !== "recorded")
    throw new PaymentRecordError("Only a counted payment can be reversed", 409);
  const invoice = (await Invoice.findById(entry.invoiceId).lean()) as InvoiceForPayment | null;
  if (!invoice) throw new PaymentRecordError("Invoice not found", 404);
  if (invoice.status === "void") throw new PaymentRecordError("Invoice is void", 409);

  const claimed = await InvoicePayment.updateOne(
    { _id: entry._id, status: "recorded" },
    {
      $set: {
        status: "reversed",
        reversedByUserId: actor.userId,
        reversedAt: new Date(),
        reversalReason: reason,
      },
    },
  );
  if ((claimed?.modifiedCount ?? 0) === 0)
    throw new PaymentRecordError("Only a counted payment can be reversed", 409);
  const before = invoice.amountPaid ?? 0;
  const after = Math.max(0, MONEY(before - entry.amount));
  const updated = await Invoice.findOneAndUpdate(
    { _id: invoice._id, amountPaid: before },
    {
      $set: {
        amountPaid: after,
        status: after >= invoice.amountDue - 0.001 ? "paid" : ISSUED_INVOICE_STATUS,
        ...(after === 0 ? { paidAt: null } : {}),
      },
    },
    { returnDocument: "after" },
  ).lean();
  if (!updated) {
    await InvoicePayment.updateOne(
      { _id: entry._id },
      { $set: { status: "recorded", reversedByUserId: "", reversedAt: null, reversalReason: "" } },
    );
    throw new PaymentRecordError("Invoice was updated by another request. Try again.", 409);
  }
  return updated;
}

/** True while an invoice has money on it (counted or waiting): it can't be voided (PAY-7). */
export async function invoiceHasPayments(invoice: { _id: unknown; amountPaid?: number }) {
  if ((invoice.amountPaid ?? 0) > 0) return true;
  await connectToDatabase();
  return Boolean(
    await InvoicePayment.exists({
      invoiceId: String(invoice._id),
      status: { $in: ["recorded", "pending_confirmation"] },
    }),
  );
}

/** The payments on an invoice, oldest first. */
export async function invoicePayments(invoiceId: string) {
  await connectToDatabase();
  const rows = (await InvoicePayment.find({ invoiceId }).sort({ createdAt: 1 }).lean()) as {
    _id: unknown;
    amount: number;
    method: string;
    reference?: string;
    paidOn: Date;
    status: string;
    source: string;
    receiptNumber?: string;
    recordedByRole: string;
    reversalReason?: string;
    needsReview?: boolean;
    reviewNote?: string;
  }[];
  return rows.map((r) => ({
    id: String(r._id),
    amount: r.amount,
    method: r.method,
    reference: r.reference ?? "",
    paidOn: new Date(r.paidOn).toISOString(),
    status: r.status,
    source: r.source,
    receiptNumber: r.receiptNumber ?? "",
    recordedByRole: r.recordedByRole,
    reversalReason: r.reversalReason ?? "",
    needsReview: Boolean(r.needsReview),
    reviewNote: r.reviewNote ?? "",
  }));
}

/** A tenant's credit balance (overpayments less what was used or refunded). */
export async function creditBalance(
  tenantId: string,
  currency: string = DEFAULT_CURRENCY,
): Promise<number> {
  await connectToDatabase();
  // Summed by the database: every movement counts, however long the history.
  // Credit is kept per currency and only spent in that currency.
  const rows = (await TenantCredit.aggregate([
    { $match: { tenantId, ...currencyFilter(currency) } },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ])) as { total?: number }[] | undefined;
  return MONEY(rows?.[0]?.total ?? 0);
}

/**
 * PAY-1, online: the provider confirmed a payment. The exact balance settles
 * the invoice; less is a part payment; more settles it and the rest becomes
 * the tenant's credit. Anything that was not the exact balance is flagged for
 * the owner or manager to look at. Idempotent per provider payment.
 */
export async function recordOnlinePayment(input: {
  invoice: InvoiceForPayment;
  providerPaymentId: string;
  provider: "mpesa" | "paystack";
  amount: number;
  paidOn: Date;
  method: string;
  reference: string;
  /** Paid in another currency: what was paid and the rate frozen at that moment. */
  fx?: {
    paidCurrency: string;
    paidAmount: number;
    rate: number;
    source: string;
    at: Date;
  } | null;
}): Promise<{
  applied: number;
  credit: number;
  settled: boolean;
  invoice: InvoiceForPayment | null;
} | null> {
  await connectToDatabase();
  const existing = await InvoicePayment.exists({ providerPaymentId: input.providerPaymentId });
  if (existing) return null;
  // Claim the provider payment first: its id is unique in the ledger, so two
  // deliveries of the same payment at the same moment can never both apply it.
  let claim: { _id: unknown };
  try {
    claim = (await InvoicePayment.create({
      currency: currencyOf(input.invoice.currency),
      fx: input.fx ?? null,
      invoiceId: String(input.invoice._id),
      tenantId: input.invoice.tenantId,
      propertyId: input.invoice.propertyId,
      ownerId: input.invoice.ownerId,
      amount: input.amount,
      method: input.method,
      reference: input.reference,
      paidOn: input.paidOn,
      source: input.provider,
      status: "recorded",
      receiptNumber: await nextReceiptNumber(input.invoice),
      recordedByUserId: "system",
      recordedByRole: "tenant",
      providerPaymentId: input.providerPaymentId,
      // Until it is applied below, a person should look at it.
      needsReview: true,
      reviewNote: "Being applied",
    })) as { _id: unknown };
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return null;
    throw error;
  }

  const system = { userId: "system", role: "system" };
  // Apply against the invoice as it is now; if a staff entry lands at the same
  // moment, read it again and retry. What can't be applied becomes credit, so
  // no money is ever recorded without counting somewhere.
  let invoice = input.invoice;
  let remaining = 0;
  let applied = 0;
  let updated: (InvoiceForPayment & { status: string }) | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    // A paid or void invoice takes nothing more: all of it becomes credit.
    remaining = isOpen(invoice.status) ? MONEY(invoice.amountDue - (invoice.amountPaid ?? 0)) : 0;
    applied = MONEY(Math.min(input.amount, Math.max(0, remaining)));
    if (applied <= 0) break;
    updated = await addToInvoice(invoice, applied, input.paidOn, system, input.method);
    if (updated) break;
    const fresh = (await Invoice.findById(invoice._id).lean()) as InvoiceForPayment | null;
    if (!fresh) break;
    invoice = fresh;
  }
  if (!updated) applied = 0;
  const credit = MONEY(input.amount - applied);
  const exact = applied > 0 && Math.abs(input.amount - remaining) < 0.005;
  const code = currencyOf(invoice.currency);
  const reviewNote = exact
    ? ""
    : credit > 0
      ? `Paid ${code} ${input.amount} online; ${code} ${credit} more than owed is kept as credit.`
      : `Paid ${code} ${input.amount} online; ${code} ${MONEY(remaining - applied)} is still owed.`;
  await InvoicePayment.updateOne({ _id: claim._id }, { $set: { needsReview: !exact, reviewNote } });
  emailReceipt(String(claim._id));
  if (credit > 0) {
    await TenantCredit.create({
      currency: currencyOf(invoice.currency),
      tenantId: invoice.tenantId,
      ownerId: invoice.ownerId,
      propertyId: invoice.propertyId,
      kind: "overpayment",
      amount: credit,
      invoiceId: String(invoice._id),
      method: input.method,
      reference: input.reference,
      byUserId: "system",
    });
  }
  if (!exact) {
    for (const reviewer of await reviewersFor(invoice)) {
      await notifyUser(reviewer, {
        type: "invoice:payment-review",
        title: "Payment to review",
        body: reviewNote,
        localize: (t) => ({
          title: t("Payment to review"),
          body: inCurrency(
            credit > 0
              ? t("Paid KES {paid} online; KES {extra} more than owed is kept as credit.", {
                  paid: String(input.amount),
                  extra: String(credit),
                })
              : t("Paid KES {paid} online; KES {left} is still owed.", {
                  paid: String(input.amount),
                  left: String(MONEY(remaining - applied)),
                }),
            code,
          ),
        }),
        data: { eventId: `${input.providerPaymentId}:review` },
        link: "/dashboard/admin/accounting",
        channels: ["in-app", "email"],
      });
    }
  }
  if (updated) await afterSettled(updated);
  return { applied, credit, settled: updated?.status === "paid", invoice: updated };
}

/** Payments the owner or manager should look at: cash to confirm, online amounts that did not match. */
export async function paymentsToReview(scope: { ownerIds?: string[]; propertyIds?: string[] }) {
  await connectToDatabase();
  const where: Record<string, unknown>[] = [];
  if (scope.ownerIds?.length) where.push({ ownerId: { $in: scope.ownerIds } });
  if (scope.propertyIds?.length) where.push({ propertyId: { $in: scope.propertyIds } });
  if (where.length === 0) return [];
  const rows = (await InvoicePayment.find({
    $and: [
      { $or: where },
      { $or: [{ status: "pending_confirmation" }, { needsReview: true, status: "recorded" }] },
    ],
    createdAt: { $gte: new Date(Date.now() - 180 * DAY_MS) },
  })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean()) as {
    _id: unknown;
    invoiceId: string;
    amount: number;
    currency?: string;
    method: string;
    reference?: string;
    paidOn: Date;
    status: string;
    reviewNote?: string;
  }[];
  return rows.map((r) => ({
    id: String(r._id),
    invoiceId: r.invoiceId,
    amount: r.amount,
    currency: currencyOf(r.currency),
    method: r.method,
    reference: r.reference ?? "",
    paidOn: new Date(r.paidOn).toISOString(),
    status: r.status,
    reviewNote: r.reviewNote ?? "",
  }));
}

/** The owner or manager marks a flagged online payment as looked at. */
export async function clearReview(id: string) {
  await connectToDatabase();
  await InvoicePayment.updateOne({ _id: id, needsReview: true }, { $set: { needsReview: false } });
}

/**
 * Uses a tenant's credit (overpayments) on a newly issued invoice. The credit
 * row is written first and the balance checked after, so two invoices issued
 * at the same moment can never spend the same credit twice.
 */
export async function applyCreditToInvoice(
  invoice: InvoiceForPayment,
): Promise<{ applied: number; invoice: InvoiceForPayment }> {
  await connectToDatabase();
  let current = invoice;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const currency = currencyOf(current.currency);
    const balance = await creditBalance(current.tenantId, currency);
    const due = MONEY(current.amountDue - (current.amountPaid ?? 0));
    const amount = MONEY(Math.min(balance, due));
    if (amount <= 0 || !isOpen(current.status)) return { applied: 0, invoice: current };
    const row = (await TenantCredit.create({
      currency,
      tenantId: current.tenantId,
      ownerId: current.ownerId,
      propertyId: current.propertyId,
      kind: "applied",
      amount: -amount,
      invoiceId: String(current._id),
      byUserId: "system",
    })) as { _id: unknown };
    if ((await creditBalance(current.tenantId, currency)) < -0.001) {
      // Someone spent it at the same moment: undo and look again.
      await TenantCredit.deleteOne({ _id: row._id });
      continue;
    }
    const system = { userId: "system", role: "system" };
    const updated = await addToInvoice(current, amount, new Date(), system, "Credit");
    if (!updated) {
      await TenantCredit.deleteOne({ _id: row._id });
      const fresh = (await Invoice.findById(current._id).lean()) as InvoiceForPayment | null;
      if (!fresh) return { applied: 0, invoice: current };
      current = fresh;
      continue;
    }
    await InvoicePayment.create({
      currency,
      invoiceId: String(current._id),
      tenantId: current.tenantId,
      propertyId: current.propertyId,
      ownerId: current.ownerId,
      amount,
      method: "Credit",
      reference: "Credit from an earlier payment",
      paidOn: new Date(),
      source: "credit",
      status: "recorded",
      receiptNumber: await nextReceiptNumber(current),
      recordedByUserId: "system",
      recordedByRole: "system",
    });
    await afterSettled(updated);
    return { applied: amount, invoice: updated };
  }
  return { applied: 0, invoice: current };
}

/**
 * PAY-8: money given back to a tenant out of their credit, recorded by the
 * owner or property manager (or the system administrator) with how and why.
 * Paid outside the platform; this is the record.
 */
export async function recordRefund(input: {
  tenantId: string;
  ownerId: string;
  propertyId: string;
  actor: LedgerActor;
  amount: number;
  method: string;
  reference?: string;
  reason: string;
  kind?: "refund" | "deposit_refund";
  /** The credit's currency (the tenant's property's). */
  currency?: string;
}): Promise<{ balance: number }> {
  if (input.actor.role !== "admin" && input.actor.role !== "system-admin") {
    throw new PaymentRecordError("Only the owner or the property manager can record a refund", 403);
  }
  await connectToDatabase();
  const amount = MONEY(input.amount);
  if (amount <= 0) throw new PaymentRecordError("Enter the amount", 400);
  const currency = currencyOf(input.currency);
  const row = (await TenantCredit.create({
    currency,
    tenantId: input.tenantId,
    ownerId: input.ownerId,
    propertyId: input.propertyId,
    kind: input.kind ?? "refund",
    amount: -amount,
    method: input.method,
    reference: input.reference ?? "",
    reason: input.reason,
    byUserId: input.actor.userId,
  })) as { _id: unknown };
  const balance = await creditBalance(input.tenantId, currency);
  if (balance < -0.001) {
    await TenantCredit.deleteOne({ _id: row._id });
    throw new PaymentRecordError("The refund is more than the tenant's credit", 400);
  }
  return { balance };
}

/**
 * A tenant's credit, newest first. `currency` is the one they are billed in
 * now; credit in any other currency (from before the property switched) is
 * listed too, so it can still be refunded.
 */
export async function creditHistory(tenantId: string, currency: string = DEFAULT_CURRENCY) {
  await connectToDatabase();
  const code = currencyOf(currency);
  const rows = (await TenantCredit.find({ tenantId })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean()) as {
    _id: unknown;
    kind: string;
    amount: number;
    currency?: string;
    method?: string;
    reference?: string;
    reason?: string;
    createdAt?: Date;
  }[];
  const totals = (await TenantCredit.aggregate([
    { $match: { tenantId } },
    { $group: { _id: { $ifNull: ["$currency", DEFAULT_CURRENCY] }, total: { $sum: "$amount" } } },
  ])) as { _id: string; total: number }[] | undefined;
  const balances: Record<string, number> = { [code]: 0 };
  for (const row of totals ?? []) {
    const total = MONEY(row.total ?? 0);
    if (currencyOf(row._id) === code || Math.abs(total) > 0.001) {
      balances[currencyOf(row._id)] = total;
    }
  }
  return {
    currency: code,
    balance: balances[code] ?? 0,
    /** Every currency with credit left, plus the current one. */
    balances,
    entries: rows.map((r) => ({
      id: String(r._id),
      kind: r.kind,
      amount: r.amount,
      currency: currencyOf(r.currency),
      method: r.method ?? "",
      reference: r.reference ?? "",
      reason: r.reason ?? "",
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
    })),
  };
}

/**
 * Pays a tenant's open invoices, oldest first, out of money already held for
 * them (the deposit at move-out, decision DEP-3). Each invoice gets its own
 * ledger record. Returns what was used; anything not used is left over.
 */
export async function payOpenInvoicesFrom(input: {
  tenantId: string;
  amount: number;
  method: string;
  reference: string;
  actor: LedgerActor;
  /** The money's currency: only invoices in it are paid. */
  currency?: string;
}): Promise<{ used: number }> {
  await connectToDatabase();
  let left = MONEY(input.amount);
  let used = 0;
  const open = (await Invoice.find({
    tenantId: input.tenantId,
    status: { $in: [...OPEN_INVOICE_STATUSES] },
    deletedAt: null,
    ...currencyFilter(input.currency ?? DEFAULT_CURRENCY),
  })
    .sort({ dueDate: 1 })
    .limit(200)
    .lean()) as InvoiceForPayment[];
  for (const row of open) {
    if (left <= 0) break;
    let invoice: InvoiceForPayment | null = row;
    for (let attempt = 0; attempt < 3 && invoice; attempt += 1) {
      const owed = MONEY(invoice.amountDue - (invoice.amountPaid ?? 0));
      const amount = MONEY(Math.min(owed, left));
      if (amount <= 0 || !isOpen(invoice.status)) break;
      const updated = await addToInvoice(invoice, amount, new Date(), input.actor, input.method);
      if (updated) {
        await InvoicePayment.create({
          currency: currencyOf(invoice.currency),
          invoiceId: String(invoice._id),
          tenantId: invoice.tenantId,
          propertyId: invoice.propertyId,
          ownerId: invoice.ownerId,
          amount,
          method: input.method,
          reference: input.reference,
          paidOn: new Date(),
          source: "manual",
          status: "recorded",
          receiptNumber: await nextReceiptNumber(invoice),
          recordedByUserId: input.actor.userId,
          recordedByRole: input.actor.role,
        });
        left = MONEY(left - amount);
        used = MONEY(used + amount);
        await afterSettled(updated);
        break;
      }
      invoice = (await Invoice.findById(invoice._id).lean()) as InvoiceForPayment | null;
    }
  }
  return { used };
}

/** What a tenant still owes on issued invoices. */
export async function outstandingFor(
  tenantId: string,
  currency: string = DEFAULT_CURRENCY,
): Promise<number> {
  await connectToDatabase();
  const rows = (await Invoice.aggregate([
    {
      $match: {
        tenantId,
        status: { $in: [...OPEN_INVOICE_STATUSES] },
        deletedAt: null,
        ...currencyFilter(currency),
      },
    },
    { $group: { _id: null, due: { $sum: "$amountDue" }, paid: { $sum: "$amountPaid" } } },
  ])) as { due?: number; paid?: number }[] | undefined;
  const row = rows?.[0];
  return MONEY(Math.max(0, (row?.due ?? 0) - (row?.paid ?? 0)));
}

/** INV-9: the tenant gets the PDF receipt by email, after the response. */
function emailReceipt(paymentId: string): void {
  soon(() => sendReceiptEmail(paymentId));
}
