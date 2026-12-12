import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { cleanFeatures } from "@/lib/building";
import { connectToDatabase } from "@/lib/mongoose";
import { asSoftDeleteModel } from "@/lib/mongoose-soft-delete";
import { notifyUnitAvailable } from "@/lib/notifications";
import { requirePermission } from "@/lib/permissions";
import { unitPhotosChanged } from "@/lib/property-publish";
import { unitUpdateInput } from "@/lib/schemas/unit";
import { Unit } from "@/models/Unit";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function loadActor(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return null;
  return auth;
}

export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;

  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }
  const auth = await loadActor(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const unit = await Unit.findById(id).lean();
  if (!unit) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const authError = await requirePermission(request, "unit:read", {
    resource: {
      ownerId: unit.ownerId,
      propertyId: unit.propertyId,
      blockId: unit.blockId,
      unitId: String(unit._id),
    },
  });
  if (authError) return authError;

  // Tenants may only read the unit they occupy.
  if (auth.role === "tenant" && !(unit.tenantId as unknown as string[]).includes(auth.userId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({ data: unit });
}

export async function PATCH(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;

  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  await connectToDatabase();
  const unit = await Unit.findById(id);
  if (!unit) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const authError = await requirePermission(request, "unit:manage", {
    resource: {
      ownerId: unit.ownerId,
      propertyId: unit.propertyId,
      blockId: unit.blockId,
      unitId: String(unit._id),
    },
  });
  if (authError) return authError;

  const body = await readJsonBody(request);
  const parsed = unitUpdateInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid unit payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const previousStatus = unit.status;
  const updates = parsed.data;
  if (updates.name && updates.name !== unit.name) {
    const clash = await Unit.findOne({
      blockId: unit.blockId,
      name: updates.name,
      _id: { $ne: unit._id },
    })
      .select("_id")
      .lean();
    if (clash) {
      return NextResponse.json(
        { error: `Unit "${updates.name}" already exists in this block` },
        { status: 409 },
      );
    }
    unit.name = updates.name;
  }
  if (updates.status !== undefined) {
    const requestedStatus = updates.status;
    if (requestedStatus === "occupied") {
      return NextResponse.json(
        { error: "Use tenant assignment to change occupancy" },
        { status: 409 },
      );
    }
    if (unit.status === "occupied" && requestedStatus !== "maintenance") {
      return NextResponse.json(
        { error: "Use tenant assignment to change occupancy" },
        { status: 409 },
      );
    }
    unit.status = requestedStatus;
    if (previousStatus !== requestedStatus) unit.statusChangedAt = new Date();
  }
  if (updates.purpose !== undefined) unit.purpose = updates.purpose;
  if (updates.rent !== undefined) unit.rent = updates.rent;
  if (updates.serviceCharge !== undefined) unit.serviceCharge = updates.serviceCharge;
  if (updates.rentIncludesServiceCharge !== undefined)
    unit.rentIncludesServiceCharge = updates.rentIncludesServiceCharge;
  if (updates.rentSharePercent !== undefined) unit.rentSharePercent = updates.rentSharePercent;
  if (updates.serviceChargeSharePercent !== undefined)
    unit.serviceChargeSharePercent = updates.serviceChargeSharePercent;
  if (updates.beds !== undefined) unit.beds = updates.beds;
  if (updates.baths !== undefined) unit.baths = updates.baths;
  if (updates.ensuites !== undefined) unit.ensuites = updates.ensuites;
  // En-suites are part of the bathroom count and need a bedroom each.
  if ((unit.ensuites ?? 0) > (unit.baths ?? 0) || (unit.ensuites ?? 0) > (unit.beds ?? 0)) {
    return NextResponse.json(
      { error: "En-suite bedrooms can't be more than the bedrooms or the bathrooms." },
      { status: 400 },
    );
  }
  if (updates.area !== undefined) unit.area = updates.area;
  if (updates.layout !== undefined) unit.layout = updates.layout;
  if (updates.features !== undefined) unit.features = cleanFeatures(updates.features);
  if (updates.kitchen !== undefined) unit.kitchen = updates.kitchen;
  const before = ((unit.photos ?? []) as string[]).join("\n");
  const photosChanged = updates.photos !== undefined && updates.photos.join("\n") !== before;
  if (photosChanged) unit.photos = updates.photos;

  await unit.save();

  // A home's photos show on Find a Home: they go through the listing check.
  let listingCheck: { passed: boolean } | null = null;
  if (photosChanged) {
    const actor = await authenticateSession(request);
    if (actor) {
      listingCheck = await unitPhotosChanged(String(unit.propertyId), {
        userId: actor.userId,
        role: actor.role,
      });
    }
  }

  if (previousStatus !== "available" && unit.status === "available") {
    await notifyUnitAvailable(unit);
  }

  return NextResponse.json({ data: unit.toObject(), ...(listingCheck ? { listingCheck } : {}) });
}

export async function DELETE(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;

  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  await connectToDatabase();
  const unit = await Unit.findById(id);
  if (!unit) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const authError = await requirePermission(request, "unit:manage", {
    resource: {
      ownerId: unit.ownerId,
      propertyId: unit.propertyId,
      blockId: unit.blockId,
      unitId: String(unit._id),
    },
  });
  if (authError) return authError;

  if (unit.status === "occupied" || (unit.tenantId as unknown as string[]).length > 0) {
    return NextResponse.json(
      { error: "Cannot delete an occupied unit. Move the tenant out first." },
      { status: 409 },
    );
  }

  await asSoftDeleteModel(Unit).softDeleteById(unit._id);
  return NextResponse.json({ data: { _id: id } });
}
