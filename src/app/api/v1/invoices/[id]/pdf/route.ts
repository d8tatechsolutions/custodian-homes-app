import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { documentReader, pdfResponse } from "@/app/api/v1/_document-access";
import { type InvoiceForDocument, invoicePdf } from "@/lib/invoice-documents";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { Invoice } from "@/models/Invoice";

/** INV-9: an invoice as a PDF, for staff who can read it or the tenant it is for. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 30 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await connectToDatabase();
  const invoice = (await Invoice.findOne({ _id: id, deletedAt: null }).lean()) as
    | (InvoiceForDocument & { status: string })
    | null;
  if (!invoice) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const language = await documentReader(request, invoice);
  if (language instanceof NextResponse) return language;
  const bytes = await invoicePdf(invoice, language);
  return pdfResponse(bytes, `invoice-${invoice.invoiceNumber || id}.pdf`);
}
