import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { publicErrorMessage } from "@/lib/public-error";
import { rateLimit } from "@/lib/rate-limit";
import { isHomeSeeker } from "@/lib/roles";
import { bookVisit, notifyVisitBooked, staffPropertyIds, VisitError } from "@/lib/visit-service";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";
import { Visit } from "@/models/Visit";

const bookInput = z.object({
  propertyId: z.string().refine((v) => isValidObjectId(v), "Invalid property"),
  unitId: z
    .string()
    .refine((v) => v === "" || isValidObjectId(v), "Invalid unit")
    .optional(),
  startsAt: z.string().datetime({ offset: true }),
  note: z.string().max(500).optional(),
});

/**
 * POST /api/v1/visits — a signed-in tenant books a free slot (confirmed at
 * once). GET — the visits the signed-in person may see: a tenant's own; staff
 * the ones they host or on properties they manage; the platform admin all.
 */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Sign in to book a visit" }, { status: 401 });
  if (!isHomeSeeker(auth.role)) {
    return NextResponse.json(
      { error: "Only member and tenant accounts can book visits" },
      { status: 403 },
    );
  }
  const parsed = bookInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }
  await connectToDatabase();
  try {
    const { visit } = await bookVisit({
      tenantUserId: auth.userId,
      propertyId: parsed.data.propertyId,
      unitId: parsed.data.unitId || null,
      startsAt: new Date(parsed.data.startsAt),
      note: parsed.data.note,
    });
    await notifyVisitBooked(visit);
    return NextResponse.json(
      { data: { id: String(visit._id), startsAt: visit.startsAt } },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof VisitError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: publicErrorMessage(error, "Could not book the visit") },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await connectToDatabase();
  const user = (await User.findById(auth.userId).select("_id role").lean()) as {
    _id: unknown;
    role: string;
  } | null;
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const when = request.nextUrl.searchParams.get("when") === "past" ? "past" : "upcoming";
  const now = new Date();
  const filter: Record<string, unknown> =
    when === "upcoming"
      ? { status: "booked", startsAt: { $gte: new Date(now.getTime() - 60 * 60_000) } }
      : {
          $or: [
            { status: { $ne: "booked" } },
            { startsAt: { $lt: new Date(now.getTime() - 60 * 60_000) } },
          ],
        };

  if (isHomeSeeker(user.role)) {
    filter.tenantUserId = auth.userId;
  } else if (!["admin", "custodian", "caretaker", "system-admin"].includes(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  } else {
    const scope = await staffPropertyIds(user);
    if (scope !== "all") {
      const visible: Record<string, unknown>[] = [{ hostUserId: auth.userId }];
      if (scope.length > 0) visible.push({ propertyId: { $in: scope } });
      filter.$and = [{ $or: visible }];
    }
  }

  const rows = (await Visit.find(filter)
    .sort({ startsAt: when === "upcoming" ? 1 : -1 })
    .limit(200)
    .lean()) as {
    _id: unknown;
    propertyId: string;
    unitId: string;
    tenantUserId: string;
    hostUserId: string;
    startsAt: Date;
    endsAt: Date;
    status: string;
    outcome: string | null;
    note: string;
    cancelReason: string;
  }[];

  const propertyIds = [...new Set(rows.map((r) => r.propertyId))];
  const unitIds = [...new Set(rows.map((r) => r.unitId).filter(Boolean))];
  const peopleIds = [...new Set(rows.flatMap((r) => [r.tenantUserId, r.hostUserId]))];
  const [properties, units, people] = await Promise.all([
    Property.find({ _id: { $in: propertyIds } })
      .select("title location")
      .lean() as Promise<{ _id: unknown; title?: string; location?: string }[]>,
    Unit.find({ _id: { $in: unitIds } })
      .select("name reservedUntil reservedForUserId")
      .lean() as Promise<
      { _id: unknown; name?: string; reservedUntil?: Date | null; reservedForUserId?: string }[]
    >,
    User.find({ _id: { $in: peopleIds } })
      .select("name phone")
      .lean() as Promise<{ _id: unknown; name?: string; phone?: string }[]>,
  ]);
  const p = new Map(properties.map((x) => [String(x._id), x]));
  const u = new Map(units.map((x) => [String(x._id), x]));
  const person = new Map(people.map((x) => [String(x._id), x]));

  const data = rows.map((r) => {
    const unit = r.unitId ? u.get(r.unitId) : undefined;
    const tenant = person.get(r.tenantUserId);
    const host = person.get(r.hostUserId);
    return {
      id: String(r._id),
      propertyId: r.propertyId,
      propertyTitle: p.get(r.propertyId)?.title ?? "",
      location: p.get(r.propertyId)?.location ?? "",
      unitId: r.unitId,
      unitName: unit?.name ?? "",
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      status: r.status,
      outcome: r.outcome,
      note: r.note,
      cancelReason: r.cancelReason,
      reservedUntil:
        unit?.reservedForUserId === r.tenantUserId &&
        unit?.reservedUntil &&
        new Date(unit.reservedUntil) > now
          ? unit.reservedUntil
          : null,
      // Each side sees who they are meeting and how to reach them.
      tenant: {
        name: tenant?.name ?? "",
        phone: isHomeSeeker(user.role) ? "" : (tenant?.phone ?? ""),
      },
      host: { name: host?.name ?? "", phone: host?.phone ?? "" },
      isHost: r.hostUserId === auth.userId,
    };
  });
  return NextResponse.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
}
