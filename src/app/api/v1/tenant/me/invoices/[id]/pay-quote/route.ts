import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveTenantActor, resolveTenantIds } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { canPayOnline } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { CheckoutFxError, quoteCharge } from "@/lib/payments/checkout-fx";
import { requirePermission } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { Invoice } from "@/models/Invoice";

/**
 * What paying this invoice online will charge (client decision 2026-12-11):
 * the invoice's own currency, or, for M-Pesa (and Paystack where the account
 * doesn't take that currency), KES at this moment's rate. The tenant sees it
 * before paying and confirms it when they pay.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await authenticateSession(request);
  const limit = await rateLimit(request, {
    windowMs: 60_000,
    limit: 30,
    key: auth ? `user:${auth.userId}` : undefined,
  });
  if (limit instanceof NextResponse) return limit;

  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid invoice id" }, { status: 400 });
  }
  const provider = request.nextUrl.searchParams.get("provider");
  if (provider !== "mpesa" && provider !== "paystack") {
    return NextResponse.json({ error: "Choose how to pay" }, { status: 400 });
  }

  const authError = await requirePermission(request, "invoice:read-own");
  if (authError) return authError;
  const userId = await resolveTenantActor(request);
  if (userId instanceof NextResponse) return userId;

  await connectToDatabase();
  const tenantIds = await resolveTenantIds(userId);
  const invoice = (await Invoice.findOne({ _id: id, tenantId: { $in: tenantIds } })
    .select("status amountDue amountPaid currency")
    .lean()) as {
    status: string;
    amountDue: number;
    amountPaid: number;
    currency?: string;
  } | null;
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  if (!canPayOnline(invoice)) {
    return NextResponse.json({ error: "Invoice is not payable online" }, { status: 409 });
  }

  try {
    const quote = await quoteCharge({
      provider,
      invoiceCurrency: invoice.currency,
      owed: invoice.amountDue - (invoice.amountPaid ?? 0),
    });
    return NextResponse.json(
      { data: quote },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (error instanceof CheckoutFxError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
