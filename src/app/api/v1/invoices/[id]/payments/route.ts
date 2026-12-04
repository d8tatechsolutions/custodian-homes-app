import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { invoicePayments } from "@/lib/invoice-payments";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { Invoice } from "@/models/Invoice";

/** Every payment on an invoice, with its receipt number and state (staff with access). */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isValidObjectId(id))
    return NextResponse.json({ error: "Invalid invoice id" }, { status: 400 });
  const gate = await requirePermission(request, "invoice:read");
  if (gate) return gate;
  await connectToDatabase();
  const invoice = await Invoice.findById(id).lean();
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  const scoped = await requirePermission(request, "invoice:read", { resource: invoice });
  if (scoped) return scoped;
  return NextResponse.json({ data: await invoicePayments(id) });
}
