import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { buyerConfirmDefect, buyerSnag, reportDefect } from "@/lib/crm/aftercare";
import { crmErrorResponse, validId, zodIssue } from "@/lib/crm/api";
import { buyerPurchaseDetail } from "@/lib/crm/buyer";
import { buyerUploadDocument, DOCUMENT_KINDS } from "@/lib/crm/documents";
import { rateLimit } from "@/lib/rate-limit";
import { isUploadedFileUrl } from "@/lib/upload-rules";

const uploadedFile = z.string().max(500).refine(isUploadedFileUrl, "Upload the file again");
const objectId = z.string().refine(isValidObjectId, "Not found");
const note = z.string().trim().max(1000).optional();
const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("document"),
    kind: z.enum(DOCUMENT_KINDS),
    fileUrl: uploadedFile,
    fileName: z.string().trim().min(1).max(200),
  }),
  z.object({ action: z.literal("snag"), snagId: objectId, accept: z.boolean(), note }),
  z.object({
    action: z.literal("defect"),
    title: z.string().trim().min(3, "Say what is wrong").max(200),
    details: z.string().trim().max(2000).optional(),
    photos: z.array(uploadedFile).max(8).optional(),
    urgency: z.enum(["urgent", "normal"]),
  }),
  z.object({ action: z.literal("defect_confirm"), defectId: objectId, fixed: z.boolean(), note }),
]);

/** One of the signed-in buyer's purchases: documents, conveyancing, snags, defects and notices. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(
      { data: await buyerPurchaseDetail(auth.userId, id) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return crmErrorResponse(error, "Could not load the purchase");
  }
}

/** The buyer uploads a document, accepts or rejects a snag fix, reports a defect or confirms a repair. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = input.safeParse(await readJsonBody(request).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  const body = parsed.data;
  try {
    // Every action is on this purchase: check it is the buyer's first.
    await buyerPurchaseDetail(auth.userId, id);
    switch (body.action) {
      case "document":
        await buyerUploadDocument(auth.userId, { reservationId: id, ...body });
        break;
      case "snag":
        await buyerSnag(auth.userId, body.snagId, body);
        break;
      case "defect":
        return NextResponse.json({
          data: await reportDefect(auth.userId, { reservationId: id, ...body }),
        });
      case "defect_confirm":
        await buyerConfirmDefect(auth.userId, body.defectId, body);
        break;
    }
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save");
  }
}
