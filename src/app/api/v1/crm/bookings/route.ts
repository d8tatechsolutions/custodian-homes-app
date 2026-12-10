import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { listBookings } from "@/lib/crm/bookings";
import { bookUnit } from "@/lib/crm/stock";
import { PLAN_TYPES } from "@/lib/crm/stock-rules";

const objectId = z.string().refine(isValidObjectId, "Invalid id");
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email");

const clientInput = z.object({
  kind: z.enum(["person", "company"]).optional(),
  name: z.string().trim().min(2, "Enter the client's name").max(150),
  phone: z.string().trim().min(6, "Enter the mobile number").max(32),
  email: email.optional(),
  taxPin: z.string().trim().max(20).optional(),
  companyRegNo: z.string().trim().max(40).optional(),
  address: z.string().trim().max(300).optional(),
  marketingConsent: z.boolean().optional(),
});

const bookingInput = z
  .object({
    developmentId: objectId,
    unitId: objectId,
    clientId: objectId.optional(),
    client: clientInput.optional(),
    planType: z.enum(PLAN_TYPES),
    instalments: z.number().int().min(1).max(120).optional(),
    everyMonths: z.number().int().min(1).max(12).optional(),
    stages: z
      .array(
        z.object({
          label: z.string().trim().min(1, "Name each stage").max(100),
          percent: z.number().gt(0).max(100),
          dueDate: z.coerce.date().nullable().optional(),
        }),
      )
      .max(20)
      .optional(),
    balanceDays: z.number().int().min(1).max(730).optional(),
    discountApprovalId: objectId.optional(),
    agentUserId: objectId.optional(),
    brokerUserId: objectId.optional(),
    note: z.string().trim().max(2000).optional(),
  })
  .refine((v) => v.clientId || v.client, "Choose the client");

const STATUSES = new Set(["requested", "confirmed", "sold", "cancelled"]);

/** Bookings I may see, with filters. */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const params = new URL(request.url).searchParams;
  const developmentId = params.get("project") ?? undefined;
  if (developmentId && !isValidObjectId(developmentId)) return NextResponse.json({ data: [] });
  const status = params.get("status") ?? undefined;
  try {
    const rows = await listBookings(actor, {
      developmentId,
      status: status && STATUSES.has(status) ? status : undefined,
      late: params.get("late") === "1",
      q: params.get("q")?.slice(0, 100) || undefined,
    });
    return NextResponse.json({ data: rows });
  } catch (error) {
    return crmErrorResponse(error, "Could not load bookings");
  }
}

/** Books a unit for a client (deposit agreed). */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 20);
  if (write instanceof NextResponse) return write;
  const parsed = bookingInput.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    const result = await bookUnit(write.actor, {
      ...parsed.data,
      stages: parsed.data.stages?.map((s) => ({ ...s, dueDate: s.dueDate ?? null })),
    });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return crmErrorResponse(error, "Could not book the unit");
  }
}
