import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { crmErrorResponse, validId } from "@/lib/crm/api";
import { type SalesDocumentKind, salesDocumentPdf } from "@/lib/crm/documents";
import { languageFromCookieHeader, translatorFor } from "@/lib/i18n";
import { connectToDatabase } from "@/lib/mongoose";
import { Reservation } from "@/models/Development";

const KINDS = new Set<SalesDocumentKind>([
  "receipt",
  "statement",
  "offer_letter",
  "schedule",
  "demand_note",
]);

/** The buyer's own receipts, statement, offer letter, schedule and demand notes. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind") as SalesDocumentKind;
  const ref = params.get("ref") ?? undefined;
  if (!KINDS.has(kind)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (kind === "receipt" && (!ref || !isValidObjectId(ref))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    await connectToDatabase();
    const row = (await Reservation.findOne({
      _id: id,
      buyerUserId: auth.userId,
      status: { $in: ["confirmed", "sold"] },
    })
      .select("developerId")
      .lean()) as { developerId: string } | null;
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const language = languageFromCookieHeader(request.headers.get("cookie"));
    const pdf = await salesDocumentPdf(row.developerId, {
      reservationId: id,
      kind,
      ref: ref?.slice(0, 40),
      language,
      t: translatorFor(language),
    });
    return new NextResponse(Buffer.from(pdf.bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${pdf.filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not make the document");
  }
}
