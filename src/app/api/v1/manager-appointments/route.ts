import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { appointmentErrorResponse, managementActor } from "@/lib/manager-api";
import { appointManager, appointmentsFor } from "@/lib/manager-appointments";
import { rateLimit } from "@/lib/rate-limit";
import { resolveUserByContact } from "@/lib/user-identity";
import { RENT_PAYEES } from "@/models/ManagerAppointment";

/** GET: appointments on my properties and the ones made to me (`?all=1` adds history). */
export async function GET(request: NextRequest) {
  const actor = await managementActor(request);
  if (actor instanceof NextResponse) return actor;
  const all = request.nextUrl.searchParams.get("all") === "1";
  return NextResponse.json({ data: await appointmentsFor(actor.userId, all) });
}

const appointInput = z
  .object({
    propertyId: z.string().refine(isValidObjectId, "Choose a property"),
    email: z.string().trim().max(320).optional(),
    phone: z.string().trim().max(32).optional(),
    feePercent: z.coerce.number().min(0).max(100),
    rentTo: z.enum(RENT_PAYEES),
    note: z.string().trim().max(2000).optional(),
  })
  .refine((v) => Boolean(v.email || v.phone), "Enter the manager's email or phone");

/** POST: the owner appoints a property manager for one of their properties. */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const actor = await managementActor(request);
  if (actor instanceof NextResponse) return actor;
  if (actor.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = appointInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  const identity = await resolveUserByContact({
    email: parsed.data.email,
    phone: parsed.data.phone,
  });
  if (!identity.ok || !identity.user) {
    return NextResponse.json(
      { error: "No property manager account was found for that contact." },
      { status: 404 },
    );
  }

  try {
    const { id } = await appointManager({
      ownerId: actor.userId,
      propertyId: parsed.data.propertyId,
      managerUserId: String(identity.user._id ?? identity.user.id ?? ""),
      feePercent: parsed.data.feePercent,
      rentTo: parsed.data.rentTo,
      note: parsed.data.note,
      invitedByUserId: actor.userId,
    });
    await writeAuditEvent({
      actor: { userId: actor.userId, role: actor.role },
      action: "manager.appointed",
      entityType: "manager-appointment",
      entityId: id,
      scope: { propertyId: parsed.data.propertyId },
      after: { feePercent: parsed.data.feePercent, rentTo: parsed.data.rentTo },
      request: {
        ip: request.headers.get("x-forwarded-for"),
        userAgent: request.headers.get("user-agent"),
      },
    }).catch(() => undefined);
    return NextResponse.json({ data: { id } }, { status: 201 });
  } catch (error) {
    return appointmentErrorResponse(error, "Could not send the request");
  }
}
