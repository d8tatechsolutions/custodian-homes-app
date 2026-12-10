import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { getAssignedPropertyIds, getManagedOwnerId, getManagedOwnerIds } from "@/lib/managed-owner";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyMoveRequestCreated } from "@/lib/notifications";
import { buildPaginationResult, parsePagination } from "@/lib/pagination";
import { getAdminAssignmentScope } from "@/lib/permissions";
import { billingFor } from "@/lib/property-billing";
import { moveRequestCreateInput } from "@/lib/schemas/move-request";
import { linkTenantRecords } from "@/lib/tenant-account";
import { MoveRequest } from "@/models/MoveRequest";
import { Property } from "@/models/Property";
import { Tenant } from "@/models/Tenant";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectToDatabase();
  const user = await User.findById(auth.userId).select("role isActive").lean();
  if (!user?.isActive) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { page, limit } = parsePagination({
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
  });
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  const role = user.role;
  if (role === "tenant") {
    filter.requestedById = String(user._id);
  } else if (role === "custodian") {
    const managedOwnerId = await getManagedOwnerId(String(user._id));
    if (!managedOwnerId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    filter.ownerId = managedOwnerId;
  } else if (role === "caretaker") {
    // Every owner of the assigned properties: an agent may work for several.
    const managedOwnerIds = await getManagedOwnerIds(String(user._id));
    if (managedOwnerIds.length === 0) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    filter.ownerId = { $in: managedOwnerIds };
    filter.propertyId = {
      $in: await getAssignedPropertyIds(String(user._id), "caretaker"),
    };
  } else if (role === "admin") {
    const scope = await getAdminAssignmentScope(String(user._id), "move-request:manage");
    const scopes: Record<string, unknown>[] = [];
    if (scope.propertyScopeIds.length > 0) {
      scopes.push({ propertyId: { $in: scope.propertyScopeIds } });
    }
    if (scope.assignedUnitIds.length > 0) {
      scopes.push({ unitId: { $in: scope.assignedUnitIds } });
    }
    if (scopes.length === 0) {
      return NextResponse.json(buildPaginationResult([], 0, page, limit));
    }
    filter.$or = scopes;
  } else if (role !== "system-admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const status = request.nextUrl.searchParams.get("status");
  if (status) filter.status = status;

  const [items, total] = await Promise.all([
    MoveRequest.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    MoveRequest.countDocuments(filter),
  ]);

  // Resolve property titles, requester names, and the requested unit so the
  // dashboard table can show which unit/property each request belongs to
  // without N+1 lookups.
  const propertyIds = [...new Set(items.map((m) => String(m.propertyId)).filter(Boolean))];
  const unitIds = [...new Set(items.map((m) => String(m.unitId ?? "")).filter(Boolean))];
  const requesterIds = [
    ...new Set(
      items.map((m) => String(m.requestedById)).filter((id) => id && id !== String(user._id)),
    ),
  ];
  const [properties, requesters, units] = await Promise.all([
    propertyIds.length
      ? Property.find({ _id: { $in: propertyIds } })
          .select("title")
          .lean()
      : Promise.resolve([]),
    requesterIds.length
      ? User.find({ _id: { $in: requesterIds } })
          .select("name email")
          .lean()
      : Promise.resolve([]),
    unitIds.length
      ? Unit.find({ _id: { $in: unitIds } })
          .select("name blockName")
          .lean()
      : Promise.resolve([]),
  ]);
  const propertyTitleById = new Map(properties.map((p) => [String(p._id), String(p.title ?? "")]));
  const requesterNameById = new Map(
    requesters.map((r) => [String(r._id), String(r.name ?? r.email ?? "")]),
  );
  const unitById = new Map(units.map((u) => [String(u._id), u]));

  const enriched = items.map((m) => {
    const unit = unitById.get(String(m.unitId ?? ""));
    return {
      ...m,
      propertyTitle: propertyTitleById.get(String(m.propertyId)) ?? "",
      requestedByName: requesterNameById.get(String(m.requestedById)) ?? "",
      unitName: unit ? String(unit.name ?? "") : "",
      blockName: unit ? String(unit.blockName ?? "") : "",
    };
  });

  return NextResponse.json(buildPaginationResult(enriched, total, page, limit));
}

export async function POST(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await readJsonBody(request);
  const parsed = moveRequestCreateInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid move request payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  await connectToDatabase();
  const user = await User.findById(auth.userId).select("role isActive email").lean();
  if (!user?.isActive) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const property = await Property.findById(parsed.data.propertyId)
    .select("_id ownerId billing")
    .lean();
  if (!property) return NextResponse.json({ error: "Property not found" }, { status: 404 });

  const role = user.role;
  const actorId = String(user._id);

  if (role === "tenant") {
    // Prefer the bound tenancy, then fall back to an email match and heal
    // the link so future lookups (units, payments, etc.) resolve directly.
    let tenant = await Tenant.findOne({ userId: actorId, propertyId: parsed.data.propertyId })
      .select("_id")
      .lean();
    if (!tenant && user.email) {
      tenant = await Tenant.findOne({
        email: user.email.trim().toLowerCase(),
        propertyId: parsed.data.propertyId,
      })
        .select("_id")
        .lean();
      if (tenant) {
        await linkTenantRecords({ _id: tenant._id }, actorId);
      }
    }
    if (!tenant) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    // Notice to move out (decision DEP-4): at least the property's notice days.
    // The owner side can agree to sooner by recording the move-out themselves.
    if (parsed.data.type === "move-out") {
      const noticeDays = billingFor(property as never).noticeDays;
      const earliest = new Date();
      earliest.setUTCHours(0, 0, 0, 0);
      earliest.setUTCDate(earliest.getUTCDate() + noticeDays);
      if (!parsed.data.requestedDate) {
        return NextResponse.json({ error: "Choose the day you will move out" }, { status: 400 });
      }
      if (parsed.data.requestedDate.getTime() < earliest.getTime()) {
        return NextResponse.json(
          {
            error:
              "Give at least the notice this property asks for. Talk to your property manager to leave sooner.",
            noticeDays,
            earliestDate: earliest.toISOString().slice(0, 10),
          },
          { status: 400 },
        );
      }
    }
    const created = await MoveRequest.create({
      ...parsed.data,
      ownerId: property.ownerId,
      requestedById: actorId,
      requestedByRole: role,
      tenantId: parsed.data.tenantId ?? String(tenant._id),
      status: "pending",
    });
    await notifyMoveRequestCreated(created);
    return NextResponse.json({ data: created }, { status: 201 });
  }

  let scopeOwnerId: string | undefined;
  if (role === "system-admin") {
    scopeOwnerId = property.ownerId;
  } else if (role === "admin") {
    const adminScope = await getAdminAssignmentScope(actorId, "move-request:manage");
    if (
      !adminScope.assignedPropertyIds.includes(parsed.data.propertyId) &&
      !adminScope.propertyScopeIds.includes(parsed.data.propertyId)
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    scopeOwnerId = property.ownerId;
  } else if (role === "caretaker") {
    // An agent may work for several owners: the property's owner must be one.
    const owners = await getManagedOwnerIds(String(user._id));
    scopeOwnerId = owners.includes(property.ownerId) ? property.ownerId : undefined;
  } else {
    scopeOwnerId = await getManagedOwnerId(String(user._id));
  }
  if (!scopeOwnerId || property.ownerId !== scopeOwnerId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const created = await MoveRequest.create({
    ...parsed.data,
    ownerId: property.ownerId,
    requestedById: actorId,
    requestedByRole: role,
    status: "pending",
  });
  await notifyMoveRequestCreated(created);
  return NextResponse.json({ data: created }, { status: 201 });
}
