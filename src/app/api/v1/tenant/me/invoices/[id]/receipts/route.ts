import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveTenantActor, resolveTenantIds } from "@/app/api/v1/_helpers";
import { invoicePayments } from "@/lib/invoice-payments";
import { connectToDatabase } from "@/lib/mongoose";
import { Invoice } from "@/models/Invoice";

/** The tenant's receipts for one of their invoices (counted payments only). */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isValidObjectId(id))
    return NextResponse.json({ error: "Invalid invoice id" }, { status: 400 });
  const userId = await resolveTenantActor(request);
  if (userId instanceof NextResponse) return userId;
  await connectToDatabase();
  const tenantIds = await resolveTenantIds(userId);
  const invoice = await Invoice.findOne({ _id: id, tenantId: { $in: tenantIds } })
    .select("_id")
    .lean();
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  const rows = (await invoicePayments(id)).filter(
    (p) => p.status === "recorded" || p.status === "reversed",
  );
  return NextResponse.json({
    data: rows.map(({ id: rowId, amount, method, reference, paidOn, status, receiptNumber }) => ({
      id: rowId,
      amount,
      method,
      reference,
      paidOn,
      status,
      receiptNumber,
    })),
  });
}
