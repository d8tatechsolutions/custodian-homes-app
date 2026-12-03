import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { managementActor } from "@/lib/manager-api";
import { ownerStatement, PERIOD } from "@/lib/owner-statements";
import { ManagerAppointment, type RentPayee } from "@/models/ManagerAppointment";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** The month's statement, for the owner, the manager and the system administrator. */
export async function GET(request: NextRequest, ctx: RouteContext) {
  const actor = await managementActor(request);
  if (actor instanceof NextResponse) return actor;
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const now = new Date();
  const fallback = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const period = request.nextUrl.searchParams.get("period") || fallback;
  if (!PERIOD.test(period)) return NextResponse.json({ error: "Invalid month" }, { status: 400 });

  const appointment = (await ManagerAppointment.findById(id).lean()) as {
    _id: unknown;
    propertyId: string;
    ownerId: string;
    managerUserId: string;
    status: string;
    feePercent: number;
    rentTo: RentPayee;
  } | null;
  const allowed =
    appointment &&
    appointment.status !== "pending" &&
    appointment.status !== "declined" &&
    appointment.status !== "cancelled" &&
    (actor.role === "system-admin" ||
      appointment.ownerId === actor.userId ||
      appointment.managerUserId === actor.userId);
  if (!appointment || !allowed) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const statement = await ownerStatement({ ...appointment, period });
  return NextResponse.json({ data: statement });
}
