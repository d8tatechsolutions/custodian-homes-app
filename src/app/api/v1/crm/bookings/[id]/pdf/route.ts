import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor, validId } from "@/lib/crm/api";
import { type SalesDocumentKind, salesDocumentPdf } from "@/lib/crm/documents";
import { loadBooking } from "@/lib/crm/stock";
import { languageFromCookieHeader, translatorFor } from "@/lib/i18n";

const KINDS = new Set<SalesDocumentKind>([
  "receipt",
  "statement",
  "offer_letter",
  "schedule",
  "demand_note",
]);

/** A sale's PDF (receipt, statement, offer letter, schedule, demand note) in the screen's language. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  if (actor.kind === "broker") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind") as SalesDocumentKind;
  const ref = params.get("ref") ?? undefined;
  if (!KINDS.has(kind)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (kind === "receipt" && (!ref || !isValidObjectId(ref))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    await loadBooking(actor, id);
    const language = languageFromCookieHeader(request.headers.get("cookie"));
    const pdf = await salesDocumentPdf(actor.developerId, {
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
