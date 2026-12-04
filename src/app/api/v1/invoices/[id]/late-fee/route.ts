import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { auditActorFrom } from "@/lib/audit-actor";
import { auditRequest, recordAudit } from "@/lib/audit-records";
import { LateFeeError, waiveLateFee } from "@/lib/late-fees";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { Invoice } from "@/models/Invoice";

const input = z.object({ action: z.literal("waive") });

/** INV-4: the owner or property manager waives an invoice's late fee. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  if (!isValidObjectId(id))
    return NextResponse.json({ error: "Invalid invoice id" }, { status: 400 });
  const gate = await requirePermission(request, "invoice:manage");
  if (gate) return gate;
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) return NextResponse.json({ error: "Check the details" }, { status: 400 });
  await connectToDatabase();
  const invoice = (await Invoice.findById(id)
    .select("_id ownerId propertyId unitId tenantId")
    .lean()) as {
    _id: unknown;
    ownerId: string;
    propertyId: string;
    unitId?: string;
  } | null;
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  const scoped = await requirePermission(request, "invoice:manage", { resource: invoice });
  if (scoped) return scoped;
  const actor = await auditActorFrom(request);
  try {
    const result = await waiveLateFee({ invoiceId: id, actor });
    await recordAudit({
      actor,
      action: "invoice.late_fee_waived",
      entityType: "invoice",
      entityId: id,
      scope: { propertyId: invoice.propertyId, unitId: invoice.unitId ?? "" },
      after: result,
      request: auditRequest(request),
    });
    return NextResponse.json({ data: result });
  } catch (error) {
    if (error instanceof LateFeeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
