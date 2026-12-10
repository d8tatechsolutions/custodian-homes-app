import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { updateProjectSales } from "@/lib/crm/stock";
import { isUploadedFileUrl } from "@/lib/upload-rules";

const percent = z.number().min(0).max(100);

const input = z.object({
  zone: z.string().trim().max(80).optional(),
  sitePin: z
    .object({
      latitude: z.number().min(-90).max(90).nullable(),
      longitude: z.number().min(-180).max(180).nullable(),
      directions: z.string().trim().max(500).optional(),
    })
    .optional(),
  sales: z
    .object({
      holdHours: z.number().int().min(1).max(720),
      agreementDays: z.number().int().min(1).max(365),
      cancellation: z.object({
        deposit: z.enum(["refund", "forfeit", "fee"]),
        feePercent: percent,
      }),
      leadCreditDays: z.number().int().min(1).max(730),
      leadAlertHours: z.number().int().min(1).max(720),
      commissionSteps: z
        .array(
          z.object({
            trigger: z.enum(["booking", "paid_percent", "sold"]),
            paidPercent: percent,
            share: percent,
          }),
        )
        .min(1)
        .max(6),
      staffCommissionPercent: percent,
      latePenalty: z.object({
        enabled: z.boolean(),
        percent,
        graceDays: z.number().int().min(0).max(90),
      }),
      brokersMayHold: z.boolean(),
      defectsMonths: z.number().int().min(0).max(60),
      urgentFixHours: z.number().int().min(1).max(720),
      normalFixDays: z.number().int().min(1).max(365),
    })
    .partial()
    .optional(),
  serviceCharge: z
    .object({
      monthlyAmount: z.number().min(0).max(100_000_000),
      covers: z.string().trim().max(2000),
      managedBy: z.string().trim().max(150),
      contactPhone: z.string().trim().max(32),
      contactEmail: z
        .string()
        .trim()
        .toLowerCase()
        .max(254)
        .refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email"),
      documents: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(150),
            fileKey: z.string().refine(isUploadedFileUrl, "Upload the file here"),
          }),
        )
        .max(20),
    })
    .partial()
    .optional(),
});

/** Developer: the project's zone, map pin, sales rules and service-charge information. */
export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 20);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    await updateProjectSales(write.actor, id, parsed.data);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the settings");
  }
}
