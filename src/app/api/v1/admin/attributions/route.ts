import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { buildPaginationResult, parsePagination } from "@/lib/pagination";
import { getAdminAssignmentScope } from "@/lib/permissions";
import { Attribution } from "@/models/Attribution";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const user = await User.findById(auth.userId).select("role isActive").lean();
  if (!user?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "admin" && user.role !== "system-admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { page, limit } = parsePagination({
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
  });
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  const status = request.nextUrl.searchParams.get("status");
  if (status) filter.status = status;

  const brokerUserId = request.nextUrl.searchParams.get("brokerUserId");
  if (brokerUserId) filter.brokerUserId = brokerUserId;

  const propertyId = request.nextUrl.searchParams.get("propertyId");
  if (propertyId) filter.propertyId = propertyId;

  if (user.role === "admin") {
    const scope = await getAdminAssignmentScope(String(user._id), "application:manage");
    if (scope.propertyScopeIds.length === 0) {
      return NextResponse.json(buildPaginationResult([], 0, page, limit));
    }
    filter.propertyId = { $in: scope.propertyScopeIds };
  }

  const [items, total] = await Promise.all([
    Attribution.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Attribution.countDocuments(filter),
  ]);

  // Names for the screens (property, unit, broker); the ids stay as before.
  const rows = items as unknown as Array<{
    propertyId?: string;
    unitId?: string;
    brokerUserId?: string;
  }>;
  const idsOf = (key: "propertyId" | "unitId" | "brokerUserId") => [
    ...new Set(rows.map((r) => r[key]).filter((v): v is string => !!v && isValidObjectId(v))),
  ];
  const [properties, units, brokers] = await Promise.all([
    Property.find({ _id: { $in: idsOf("propertyId") } })
      .select("title")
      .lean<{ _id: unknown; title?: string }[]>(),
    Unit.find({ _id: { $in: idsOf("unitId") } })
      .select("name")
      .lean<{ _id: unknown; name?: string }[]>(),
    User.find({ _id: { $in: idsOf("brokerUserId") } })
      .select("name")
      .lean<{ _id: unknown; name?: string }[]>(),
  ]);
  const name = (list: { _id: unknown; title?: string; name?: string }[]) =>
    new Map(list.map((d) => [String(d._id), (d.title ?? d.name ?? "").trim()]));
  const propertyName = name(properties);
  const unitName = name(units);
  const brokerName = name(brokers);
  const enriched = rows.map((r) => ({
    ...r,
    propertyTitle: (r.propertyId && propertyName.get(r.propertyId)) || "",
    unitName: (r.unitId && unitName.get(r.unitId)) || "",
    brokerName: (r.brokerUserId && brokerName.get(r.brokerUserId)) || "",
  }));

  return NextResponse.json(buildPaginationResult(enriched, total, page, limit));
}
