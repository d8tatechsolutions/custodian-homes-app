import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { billingCurrency } from "@/lib/billing-currency";
import { codeAmount, inCurrency } from "@/lib/currency";
import { managementActor } from "@/lib/manager-api";
import { notifyUser } from "@/lib/notifications";
import { PERIOD } from "@/lib/owner-statements";
import { rateLimit } from "@/lib/rate-limit";
import { ManagerAppointment } from "@/models/ManagerAppointment";
import { Remittance } from "@/models/Remittance";
import { User } from "@/models/User";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const remittanceInput = z.object({
  period: z.string().regex(PERIOD, "Choose the month"),
  amount: z.coerce.number().positive("Enter the amount").max(1_000_000_000),
  method: z.enum(["mpesa", "bank", "cash", "other"]),
  reference: z.string().trim().max(100).optional(),
  note: z.string().trim().max(2000).optional(),
  paidOn: z.coerce.date(),
});

/**
 * The manager records money sent on to the owner (rent paid into the
 * manager's account, decision 2026-12-03). A record only; the owner confirms.
 */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const actor = await managementActor(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const parsed = remittanceInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  const appointment = (await ManagerAppointment.findOne({
    _id: id,
    managerUserId: actor.userId,
    status: { $in: ["active", "ended"] },
  }).lean()) as {
    _id: unknown;
    propertyId: string;
    ownerId: string;
    managerUserId: string;
    rentTo: string;
  } | null;
  if (!appointment) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (appointment.rentTo !== "manager") {
    return NextResponse.json(
      { error: "Rent on this property is paid to the owner, so there is nothing to send on." },
      { status: 409 },
    );
  }
  const now = new Date();
  if (parsed.data.paidOn.getTime() > now.getTime() + 60_000) {
    return NextResponse.json({ error: "The date can't be in the future" }, { status: 400 });
  }

  const currency = await billingCurrency({ propertyId: appointment.propertyId });
  const created = (await Remittance.create({
    appointmentId: String(appointment._id),
    propertyId: appointment.propertyId,
    ownerId: appointment.ownerId,
    managerUserId: actor.userId,
    period: parsed.data.period,
    amount: Math.round(parsed.data.amount * 100) / 100,
    currency,
    method: parsed.data.method,
    reference: parsed.data.reference ?? "",
    note: parsed.data.note ?? "",
    paidOn: parsed.data.paidOn,
  })) as { _id: unknown };

  const manager = (await User.findById(actor.userId).select("name").lean()) as {
    name?: string;
  } | null;
  const name = manager?.name?.trim() || "Your property manager";
  const amount = Math.round(parsed.data.amount * 100) / 100;
  await notifyUser(appointment.ownerId, {
    type: "manager:remittance",
    title: "Money sent to you",
    body: `${name} recorded ${codeAmount(amount, currency)} sent to you for ${parsed.data.period}. Confirm it on your Management page.`,
    localize: (t) => ({
      title: t("Money sent to you"),
      body: inCurrency(
        t(
          "{name} recorded KES {amount} sent to you for {month}. Confirm it on your Management page.",
          { name, amount: amount.toLocaleString("en-KE"), month: parsed.data.period },
        ),
        currency,
      ),
    }),
    data: { eventId: `${String(created._id)}:recorded`, remittanceId: String(created._id) },
    link: "/dashboard/admin/management",
    channels: ["in-app", "email"],
  });
  await writeAuditEvent({
    actor: { userId: actor.userId, role: actor.role },
    action: "remittance.recorded",
    entityType: "remittance",
    entityId: String(created._id),
    scope: { propertyId: appointment.propertyId },
    after: { amount, period: parsed.data.period, method: parsed.data.method },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  }).catch(() => undefined);
  return NextResponse.json({ data: { id: String(created._id) } }, { status: 201 });
}
