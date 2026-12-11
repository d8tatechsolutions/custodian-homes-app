import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  isDuplicateKeyError,
  readJsonBody,
  resolveTenantActor,
  resolveTenantIds,
} from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { getAppUrl } from "@/lib/brand";
import { canPayOnline } from "@/lib/invoicing";
import { rentPayeeUserId } from "@/lib/manager-appointments";
import { connectToDatabase } from "@/lib/mongoose";
import {
  type ChargeQuote,
  CheckoutFxError,
  checkConfirmed,
  quoteCharge,
} from "@/lib/payments/checkout-fx";
import {
  buildMpesaCallbackToken,
  initiateStkPush,
  MpesaProviderError,
  type StkPushResult,
} from "@/lib/payments/mpesa";
import { getOwnerPaymentConfig, resolveDarajaConfig } from "@/lib/payments/owner-config";
import { PAYMENT_HOLD_MINUTES } from "@/lib/payments/provider";
import { requirePermission } from "@/lib/permissions";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { mpesaInitiateInput } from "@/lib/schemas";
import { Invoice } from "@/models/Invoice";
import { Payment } from "@/models/Payment";

/** The new amount to show after the rate moved (null if rates are unavailable). */
async function safeQuote(invoice: { currency?: string; amountDue: number; amountPaid: number }) {
  return quoteCharge({
    provider: "mpesa",
    invoiceCurrency: invoice.currency,
    owed: invoice.amountDue - invoice.amountPaid,
  }).catch(() => null);
}

function pendingResponse(payment: { _id: unknown; providerReference: string; expiresAt: Date }) {
  return NextResponse.json({
    data: {
      paymentId: String(payment._id),
      reference: payment.providerReference,
      expiresAt: payment.expiresAt,
      status: "pending",
    },
  });
}

/**
 * Initiates an owner-collected M-Pesa STK push for a tenant's invoice.
 *
 * Unlike Paystack (hosted checkout, client-supplied reference), Daraja does not
 * accept a caller reference — the `CheckoutRequestID` is only known after the
 * prompt is sent. So this route is STK-first: it prompts the phone, then
 * persists the `Payment` row keyed by that CheckoutRequestID. The
 * pending-per-invoice unique index still guarantees at most one live attempt;
 * the small window between the push and the insert is guarded by the reuse
 * pre-check and the per-user rate limit.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid invoice id" }, { status: 400 });
  }

  const auth = await authenticateSession(request);
  const limit = await rateLimit(request, {
    windowMs: 60_000,
    limit: 5,
    key: auth ? `user:${auth.userId}` : undefined,
  });
  if (limit instanceof NextResponse) return limit;

  const authError = await requirePermission(request, "invoice:read-own");
  if (authError) return authError;

  const userId = await resolveTenantActor(request);
  if (userId instanceof NextResponse) return userId;

  await connectToDatabase();

  const tenantIds = await resolveTenantIds(userId);
  const invoice = await Invoice.findOne({ _id: id, tenantId: { $in: tenantIds } }).lean();
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  if (!canPayOnline(invoice)) {
    const message =
      invoice.status === "paid"
        ? "Invoice is already paid"
        : invoice.status === "void"
          ? "Invoice is void"
          : invoice.status === "draft"
            ? "Draft invoices cannot be paid online"
            : "Invoice is not payable online";
    return NextResponse.json({ error: message }, { status: 409 });
  }

  // Rent goes to the manager's M-Pesa when the owner chose so (decision 2026-12-03).
  const payeeUserId = await rentPayeeUserId(String(invoice.propertyId ?? ""), invoice.ownerId);
  const config = resolveDarajaConfig(await getOwnerPaymentConfig(payeeUserId));
  if (!config) {
    return NextResponse.json(
      { error: "M-Pesa is not configured for this property owner" },
      { status: 503 },
    );
  }

  const body = await readJsonBody(request);
  const parsed = mpesaInitiateInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payment payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const now = new Date();

  // Reuse a live attempt: an M-Pesa prompt is already out, so return its
  // reference for polling. A live attempt under a different provider means the
  // tenant is mid-checkout elsewhere; never stack a second one.
  const existing = await Payment.findOne({
    invoiceId: id,
    status: "pending",
    expiresAt: { $gt: now },
  }).lean();
  if (existing) {
    if (existing.provider === "mpesa") return pendingResponse(existing);
    return NextResponse.json(
      { error: "Another payment is already in progress for this invoice" },
      { status: 409 },
    );
  }

  // Lapsed pending windows become "abandoned" history.
  await Payment.updateMany(
    { invoiceId: id, status: "pending", expiresAt: { $lte: now } },
    { $set: { status: "abandoned" } },
  );

  // A non-KES invoice is converted to KES at this moment's rate; the tenant
  // confirms the amount they were shown (client decision 2026-12-11).
  let quote: ChargeQuote;
  try {
    quote = await quoteCharge({
      provider: "mpesa",
      invoiceCurrency: invoice.currency,
      owed: invoice.amountDue - invoice.amountPaid,
    });
    checkConfirmed(quote, parsed.data.confirmedAmountMinor);
  } catch (error) {
    if (error instanceof CheckoutFxError) {
      return NextResponse.json(
        { error: error.message, quote: error.status === 409 ? await safeQuote(invoice) : null },
        { status: error.status },
      );
    }
    throw error;
  }
  const amountMinor = quote.chargeMinor;
  // Prefer the billing account as the callback payee so in-flight reconciliation
  // can resolve the payment without relying on the legacy owner field.
  const payeeId =
    payeeUserId !== invoice.ownerId ? payeeUserId : invoice.billingAccountId || invoice.ownerId;
  const token = buildMpesaCallbackToken(payeeId);
  const callbackUrl = `${getAppUrl()}/api/v1/payments/mpesa/callback/${payeeId}/${token}`;

  let stk: StkPushResult;
  try {
    stk = await initiateStkPush(config, {
      phone: parsed.data.phone,
      amountMinor,
      accountReference: invoice.invoiceNumber,
      transactionDesc: `Rent ${invoice.period}`,
      callbackUrl,
    });
  } catch (error) {
    if (error instanceof MpesaProviderError) {
      console.warn(`[payments] mpesa initiate failed invoice=${id} reason=${error.message}`);
    }
    return NextResponse.json({ error: "Payment provider error" }, { status: 502 });
  }

  const expiresAt = new Date(now.getTime() + PAYMENT_HOLD_MINUTES * 60_000);
  let payment: { _id: unknown; providerReference: string; expiresAt: Date } | null = null;
  try {
    payment = await Payment.create({
      provider: "mpesa",
      providerReference: stk.checkoutRequestId,
      invoiceId: id,
      tenantId: invoice.tenantId,
      unitId: invoice.unitId ?? "",
      ownerId: invoice.ownerId,
      billingAccountId: invoice.billingAccountId ?? "",
      ...(payeeUserId !== invoice.ownerId ? { payeeUserId } : {}),
      propertyId: invoice.propertyId,
      amountMinor,
      currency: quote.chargeCurrency,
      fx: quote.fx,
      status: "pending",
      channel: "mpesa",
      initiatedAt: now,
      expiresAt,
      lastEvent: "stk_sent",
      rawEvent: { merchantRequestId: stk.merchantRequestId },
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;

    // A concurrent initiate won the pending-per-invoice race, or this STK is a
    // replay of an identical CheckoutRequestID. Return the surviving row.
    const survivor = await Payment.findOne({ invoiceId: id, status: "pending" }).lean();
    if (survivor) return pendingResponse(survivor);
    const withReference = await Payment.findOne({
      provider: "mpesa",
      providerReference: stk.checkoutRequestId,
    }).lean();
    if (withReference) return pendingResponse(withReference);
    return NextResponse.json({ error: "Could not record payment" }, { status: 409 });
  }

  if (!payment) {
    return NextResponse.json({ error: "Could not record payment" }, { status: 409 });
  }

  console.info(
    `[payments] mpesa initiate invoice=${id} checkout=${stk.checkoutRequestId} amountMinor=${amountMinor}`,
  );

  return NextResponse.json({
    data: {
      paymentId: String(payment._id),
      reference: payment.providerReference,
      expiresAt,
      status: "pending",
      customerMessage: stk.customerMessage,
    },
  });
}
