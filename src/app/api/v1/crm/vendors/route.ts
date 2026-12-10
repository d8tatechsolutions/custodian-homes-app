import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAudit } from "@/lib/audit-records";
import { requireCan } from "@/lib/crm/actor";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { connectToDatabase } from "@/lib/mongoose";
import { normalizeNewPhone } from "@/lib/user-identity";
import { Vendor } from "@/models/Vendor";

const input = z.object({
  name: z.string().trim().min(2, "Enter the name").max(120),
  phone: z.string().trim().min(6, "Enter the mobile number").max(32),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email")
    .optional(),
  trade: z.string().trim().max(60).optional(),
});

/**
 * The developer's service providers (contractors) for defects after handover.
 * The same list as Tasks' service providers; no contractor accounts.
 */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    requireCan(actor, "aftercare_manage");
    await connectToDatabase();
    const rows = (await Vendor.find({ ownerId: actor.developerId, isActive: true })
      .select("name phone trades")
      .sort({ name: 1 })
      .limit(500)
      .lean()) as { _id: unknown; name: string; phone: string; trades?: string[] }[];
    return NextResponse.json({
      data: rows.map((r) => ({
        id: String(r._id),
        name: r.name,
        phone: r.phone,
        trades: r.trades ?? [],
      })),
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load service providers");
  }
}

export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 20);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  const phone = normalizeNewPhone(parsed.data.phone);
  if (!phone) {
    return NextResponse.json(
      { error: "Enter a valid mobile number with its country code" },
      { status: 400 },
    );
  }
  try {
    requireCan(write.actor, "aftercare_manage");
    await connectToDatabase();
    const created = (await Vendor.create({
      ownerId: write.actor.developerId,
      name: parsed.data.name,
      phone,
      email: parsed.data.email ?? "",
      trades: parsed.data.trade ? [parsed.data.trade] : [],
      createdBy: write.actor.userId,
    })) as { _id: unknown };
    await recordAudit({
      actor: { userId: write.actor.userId, role: write.actor.kind },
      action: "crm.vendor_added",
      entityType: "vendor",
      entityId: String(created._id),
    });
    return NextResponse.json({ data: { id: String(created._id) } }, { status: 201 });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the service provider");
  }
}
