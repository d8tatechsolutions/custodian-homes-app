import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { documentReader, pdfResponse } from "@/app/api/v1/_document-access";
import { receiptPdf } from "@/lib/invoice-documents";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { Invoice } from "@/models/Invoice";
import { InvoicePayment } from "@/models/InvoicePayment";

/** INV-9: one payment's receipt as a PDF (recorded payments only). */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await connectToDatabase();
  const payment = (await InvoicePayment.findById(id)
    .select("invoiceId status receiptNumber")
    .lean()) as {
    invoiceId: string;
    status: string;
    receiptNumber?: string;
  } | null;
  if (!payment || payment.status !== "recorded") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const invoice = (await Invoice.findById(payment.invoiceId)
    .select("tenantId ownerId propertyId unitId status")
    .lean()) as {
    tenantId: string;
    ownerId: string;
    propertyId: string;
    unitId?: string;
    status: string;
  } | null;
  if (!invoice) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const language = await documentReader(request, invoice);
  if (language instanceof NextResponse) return language;
  const result = await receiptPdf(id, language);
  if (!result) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return pdfResponse(result.bytes, `receipt-${payment.receiptNumber || id}.pdf`);
}
