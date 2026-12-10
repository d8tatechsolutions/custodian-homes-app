import { recordInvoiceAudit } from "@/lib/audit-records";
import { currencyOf } from "@/lib/currency";
import { recordOnlinePayment } from "@/lib/invoice-payments";
import {
  computeInvoicePaymentSplit,
  computePaymentSplit,
  type PaymentSplitResult,
} from "@/lib/payment-split";
import { type CheckoutFx, invoiceAmountFor } from "@/lib/payments/checkout-fx";
import type { PaymentProviderName } from "@/lib/payments/provider";
import { mapChannelToMethod, toMinorUnits } from "@/lib/payments/provider";
import { Invoice } from "@/models/Invoice";
import { Lease } from "@/models/Lease";
import { Payment } from "@/models/Payment";
import { PaymentSplit } from "@/models/PaymentSplit";
import { Unit } from "@/models/Unit";

/** Provider callbacks act as the system, not as a signed-in user. */
const SYSTEM_ACTOR = { userId: "system", role: "system" };

export type PaymentSettlementSource = "webhook" | "verify";

export interface ApplyProviderPaymentInput {
  provider: PaymentProviderName;
  providerReference: string;
  amountMinor: number;
  currency: string;
  channel?: string;
  paidAt?: Date | string | null;
  source: PaymentSettlementSource;
}

export type ApplyProviderPaymentOutcome =
  | "settled"
  | "already-settled"
  | "amount-mismatch"
  | "invoice-voided"
  | "invoice-missing"
  | "unknown-reference";

interface PaymentLike {
  _id: unknown;
  paidAt?: Date;
  notes?: string[];
}

interface InvoiceLike {
  _id: unknown;
  status: string;
  amountDue: number;
  amountPaid: number;
  tenantId: string;
  leaseId: string;
  propertyId: string;
  ownerId: string;
  period: string;
  rentAmount?: number;
  serviceChargeAmount?: number;
  rentIncludesServiceCharge?: boolean;
  notes?: string;
}

function safePaidAt(paidAt: Date | string | null | undefined, fallback: Date): Date {
  if (!paidAt) return fallback;
  const parsed = new Date(paidAt);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

/**
 * Flips the Payment ledger row to success. Best-effort: a failure here must
 * never fail the webhook response (Paystack retries non-2xx responses and the
 * payment is already recorded on the invoice).
 */
async function flipPaymentToSuccess(
  payment: PaymentLike,
  paidAt: Date,
  source: PaymentSettlementSource,
  invoice?: InvoiceLike,
): Promise<void> {
  try {
    const setFields: Record<string, unknown> = {
      status: "success",
      paidAt: payment.paidAt ?? paidAt,
      lastEvent: source,
    };
    if (invoice && (invoice as { billingAccountId?: string }).billingAccountId) {
      setFields.billingAccountId = (invoice as { billingAccountId?: string }).billingAccountId;
    }
    if (invoice && (invoice as { unitId?: string }).unitId) {
      setFields.unitId = (invoice as { unitId?: string }).unitId;
    }
    await Payment.updateOne({ _id: payment._id }, { $set: setFields });
  } catch (error) {
    console.warn(`[payments] ledger flip failed reference=${String(payment._id)}`, error);
  }
}

async function recordMismatch(
  payment: PaymentLike,
  invoice: InvoiceLike,
  expectedMinor: number,
  input: ApplyProviderPaymentInput,
  paidAt: Date,
): Promise<void> {
  const note = `Amount mismatch: provider sent ${input.amountMinor} minor units, invoice requires ${expectedMinor}`;
  try {
    await Payment.updateOne(
      { _id: payment._id },
      {
        $set: { status: "success", paidAt: payment.paidAt ?? paidAt, lastEvent: input.source },
        $push: { notes: note },
      },
    );
  } catch (error) {
    console.warn(
      `[payments] mismatch ledger update failed reference=${String(payment._id)}`,
      error,
    );
  }
  try {
    await Invoice.updateOne(
      { _id: invoice._id },
      { $set: { notes: invoice.notes ? `${invoice.notes}\n${note}` : note } },
    );
  } catch (error) {
    console.warn(`[payments] mismatch invoice update failed invoice=${String(invoice._id)}`, error);
  }
}

/**
 * The provider reports a currency other than the one charged: nothing is
 * applied automatically; the payment is noted for the owner or manager.
 */
async function recordCurrencyMismatch(
  payment: PaymentLike,
  invoice: InvoiceLike,
  input: ApplyProviderPaymentInput,
  charged: string,
  paidAt: Date,
): Promise<void> {
  const note = `Currency mismatch: provider sent ${input.amountMinor} minor units of ${input.currency}, charged in ${charged}`;
  try {
    await Payment.updateOne(
      { _id: payment._id },
      {
        $set: { status: "success", paidAt: payment.paidAt ?? paidAt, lastEvent: input.source },
        $push: { notes: note },
      },
    );
    await Invoice.updateOne(
      { _id: invoice._id },
      {
        $set: {
          notes: invoice.notes
            ? `${invoice.notes}
${note}`
            : note,
        },
      },
    );
  } catch (error) {
    console.warn(
      `[payments] currency mismatch note failed reference=${String(payment._id)}`,
      error,
    );
  }
  await recordInvoiceAudit(
    null,
    SYSTEM_ACTOR,
    "invoice.online_payment_mismatch",
    invoice,
    invoice,
    invoice,
    {
      provider: input.provider,
      providerReference: input.providerReference,
      currencyReceived: input.currency,
      currencyCharged: charged,
      amountReceived: input.amountMinor / 100,
    },
  );
}

/**
 * Best-effort record of how a settled payment divides between rent (→ owner)
 * and service charge (→ caretaker). Never throws: a failure here must not
 * block or overturn a successful settlement.
 */
async function recordPaymentSplit(
  payment: PaymentLike,
  invoice: InvoiceLike,
  amountMinor: number,
): Promise<void> {
  try {
    if (!invoice.leaseId) return; // manual invoices have no unit → no split
    const lease = await Lease.findById(invoice.leaseId).select("unitId").lean();
    if (!lease?.unitId) return;

    // Modern invoices carry an immutable rent/service-fee snapshot. Fall back
    // to the unit's legacy inclusive percentages only for older documents.
    let split: PaymentSplitResult;
    if (typeof invoice.rentAmount === "number" && typeof invoice.serviceChargeAmount === "number") {
      split = computeInvoicePaymentSplit(invoice, amountMinor);
    } else {
      const unit = await Unit.findById(lease.unitId).lean();
      if (!unit) return;
      split = computePaymentSplit(
        {
          rentIncludesServiceCharge: !!unit.rentIncludesServiceCharge,
          rentSharePercent: unit.rentSharePercent ?? 0,
          serviceChargeSharePercent: unit.serviceChargeSharePercent ?? 0,
        },
        amountMinor,
      );
    }

    await PaymentSplit.create({
      paymentId: String(payment._id),
      invoiceId: String(invoice._id),
      unitId: String(lease.unitId),
      propertyId: invoice.propertyId,
      ownerId: invoice.ownerId,
      billingAccountId: (invoice as { billingAccountId?: string }).billingAccountId ?? "",
      period: invoice.period,
      rentMinor: split.rentMinor,
      serviceChargeMinor: split.serviceChargeMinor,
    });
  } catch (error) {
    console.warn(
      `[payments] payment-split record failed payment=${String(payment._id)} invoice=${String(invoice._id)}`,
      error,
    );
  }
}

/**
 * The single settlement setter shared by the webhook and the verify fallback.
 *
 * The initiation-created `Payment` row (keyed by `{provider, providerReference}`)
 * is the only trusted reference→invoice map, and the invoice flip is a
 * conditional `findOneAndUpdate` so a concurrent staff mark-paid / webhook
 * delivery can never overwrite each other — whichever writer wins, the other
 * observes a non-matching document and reports `already-settled`.
 *
 * Never throws for provider/ledger inconsistencies: every outcome except a
 * genuine database failure is classified and returned so the webhook can ack.
 */

export async function applyProviderPayment(
  input: ApplyProviderPaymentInput,
): Promise<{ outcome: ApplyProviderPaymentOutcome }> {
  const payment = await Payment.findOne({
    provider: input.provider,
    providerReference: input.providerReference,
  }).lean();
  if (!payment) {
    return { outcome: "unknown-reference" };
  }

  const invoice = await Invoice.findById(payment.invoiceId).lean();
  if (!invoice) {
    return { outcome: "invoice-missing" };
  }

  // Already settled (a replayed callback, or one settled before the ledger
  // existed): nothing more to record.
  if ((payment as { status?: string }).status === "success") {
    return { outcome: "already-settled" };
  }

  const now = new Date();
  const paidAt = safePaidAt(input.paidAt, now);
  const owedMinor = toMinorUnits(invoice.amountDue - invoice.amountPaid);

  // What the money pays off, in the invoice's currency (client decision
  // 2026-12-11). A charge in another currency converts back at the rate frozen
  // when the tenant paid; the provider must report the currency we charged in.
  const charged = payment as { amountMinor: number; currency?: string; fx?: CheckoutFx | null };
  const chargedCurrency = currencyOf(charged.currency);
  if (input.currency && currencyOf(input.currency) !== chargedCurrency) {
    await recordCurrencyMismatch(payment, invoice, input, chargedCurrency, paidAt);
    return { outcome: "amount-mismatch" };
  }
  const fx = charged.fx?.invoiceCurrency ? charged.fx : null;
  const amount = fx
    ? invoiceAmountFor(fx, input.amountMinor, charged.amountMinor)
    : input.amountMinor / 100;
  const expectedMinor = fx ? charged.amountMinor : owedMinor;

  // Every confirmed payment is recorded (decision PAY-1, 2026-12-03): the
  // exact balance settles the invoice, less is a part payment, more settles it
  // and the rest becomes the tenant's credit; anything but the exact balance is
  // flagged for the owner or manager. A replayed callback records nothing new.
  const result = await recordOnlinePayment({
    invoice: invoice as never,
    providerPaymentId: String(payment._id),
    provider: input.provider === "paystack" ? "paystack" : "mpesa",
    amount,
    paidOn: paidAt,
    method: mapChannelToMethod(input.channel),
    reference: input.providerReference,
    fx: fx
      ? {
          paidCurrency: chargedCurrency,
          paidAmount: input.amountMinor / 100,
          rate: fx.rate,
          source: fx.source,
          at: new Date(fx.publishedAt || paidAt),
        }
      : null,
  });
  await flipPaymentToSuccess(payment, paidAt, input.source, invoice);
  if (!result) return { outcome: "already-settled" };

  const exact = fx
    ? input.amountMinor === charged.amountMinor &&
      Math.abs(toMinorUnits(fx.invoiceAmount) - owedMinor) <= 1 &&
      invoice.status !== "paid"
    : input.amountMinor === expectedMinor && invoice.status !== "paid";
  if (result.applied > 0) {
    await recordPaymentSplit(payment, invoice, toMinorUnits(result.applied));
  }
  if (invoice.status === "void") {
    await recordMismatch(payment, invoice, expectedMinor, input, paidAt);
    return { outcome: "invoice-voided" };
  }
  if (invoice.status === "paid") return { outcome: "already-settled" };

  if (!exact) {
    await recordMismatch(payment, invoice, expectedMinor, input, paidAt);
    await recordInvoiceAudit(
      null,
      SYSTEM_ACTOR,
      "invoice.online_payment_mismatch",
      invoice,
      invoice,
      invoice,
      {
        provider: input.provider,
        providerReference: input.providerReference,
        amountReceived: input.amountMinor / 100,
        amountExpected: expectedMinor / 100,
        applied: result.applied,
        credit: result.credit,
      },
    );
    return { outcome: "amount-mismatch" };
  }

  await recordInvoiceAudit(
    null,
    SYSTEM_ACTOR,
    "invoice.paid_online",
    invoice,
    invoice,
    result.invoice ?? invoice,
    {
      provider: input.provider,
      providerReference: input.providerReference,
    },
  );
  return { outcome: "settled" };
}
