import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { normalizeAmenities } from "@/lib/amenities";
import { unitRentAt } from "@/lib/amounts";
import { authenticateSession } from "@/lib/auth-scope";
import { UNIT_PURPOSES } from "@/lib/domain-enums";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { HOME_COUNTRY_CODES } from "@/lib/home-countries";
import { getPropertyStaffIds } from "@/lib/managed-owner";
import { activeAppointmentFor, closeAppointmentsForProperty } from "@/lib/manager-appointments";
import { connectToDatabase } from "@/lib/mongoose";
import { asSoftDeleteModel } from "@/lib/mongoose-soft-delete";
import {
  type Action,
  getAdminAssignmentScope,
  getStaffAssignmentScope,
  isFullControlRole,
  requirePermission,
} from "@/lib/permissions";
import {
  checkAndPublish,
  checkedFieldsChanged,
  listingCheckView,
  publishStep,
  withdrawListing,
} from "@/lib/property-publish";
import {
  syncPropertyStaffAssignments,
  validatePropertyStaffAssignments,
} from "@/lib/property-staff";
import { isActivePropertyTypeKey } from "@/lib/property-type-store";
import { PUBLIC_PROPERTY_FIELDS } from "@/lib/public-property";
import { layoutRentsInput } from "@/lib/schemas/structure";
import { brokersForUnits } from "@/lib/unit-broker";
import { isPropertyImageUrl, MAX_PROPERTY_IMAGES, PROPERTY_IMAGE_ERROR } from "@/lib/upload-rules";
import { VERIFICATION_REQUIRED_MESSAGE } from "@/lib/verification";
import { ownerCanPublish } from "@/lib/verification-server";
import { Property } from "@/models/Property";
import { Tenant } from "@/models/Tenant";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

const propertyUpdate = z.object({
  title: z.string().max(150).trim().min(1).optional(),
  type: z.string().trim().min(1).optional(),
  location: z.string().trim().min(1).optional(),
  country: z.enum(HOME_COUNTRY_CODES, { message: "Choose a country from the list" }).optional(),
  price: z.coerce.number().nonnegative().optional(),
  // Rent for each type of home (client sketch review, 2026-12-11).
  layoutRents: layoutRentsInput.optional(),
  beds: z.coerce.number().int().nonnegative().optional(),
  baths: z.coerce.number().int().nonnegative().optional(),
  area: z.coerce.number().nonnegative().optional(),
  images: z
    .array(z.string().trim().refine(isPropertyImageUrl, PROPERTY_IMAGE_ERROR))
    .max(MAX_PROPERTY_IMAGES, `Up to ${MAX_PROPERTY_IMAGES} photos`)
    .optional(),
  amenities: z.array(z.string()).optional(),
  status: z.enum(["available", "occupied", "maintenance"]).optional(),
  dateCompleted: z.coerce.date().nullable().optional(),
  purpose: z.enum(UNIT_PURPOSES).optional(),
  published: z.boolean().optional(),
  caretakerIds: z.array(z.string()).optional(),
  custodianIds: z.array(z.string()).optional(),
  description: z.string().max(5000).optional(),
});

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid property id" }, { status: 400 });
  }

  await connectToDatabase();
  const authUser = await authenticateSession(request);
  let actor: { _id: string; role: string } | null = null;
  if (authUser) {
    const doc = await User.findById(authUser.userId).select("_id role isActive").lean();
    actor = doc?.isActive ? { _id: String(doc._id), role: doc.role } : null;
  }

  const PUBLIC_PROJECTION = PUBLIC_PROPERTY_FIELDS;

  let property: { status?: string; _id?: unknown } | null = null;
  if (!actor) {
    property = await Property.findOne({ _id: id, status: "available", published: true })
      .select(PUBLIC_PROJECTION)
      .lean();
  } else if (actor.role === "system-admin") {
    property = await Property.findById(id).lean();
  } else if (actor.role === "custodian" || actor.role === "caretaker") {
    // Assignment-only scoping.
    const staffScope = await getStaffAssignmentScope(
      actor._id,
      actor.role,
      "property:read" as unknown as Action,
    );
    if (staffScope.hasAssignments && staffScope.assignedPropertyIds.includes(id)) {
      property = await Property.findById(id).lean();
    }
  } else if (actor.role === "admin") {
    const adminScope = await getAdminAssignmentScope(
      actor._id,
      "property:read" as unknown as Action,
    );
    if (adminScope.assignedPropertyIds.includes(id)) {
      property = await Property.findById(id).lean();
    }
  } else {
    property = await Property.findOne({ _id: id, status: "available", published: true })
      .select(PUBLIC_PROJECTION)
      .lean();
  }

  if (!property) {
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  }

  const includeUnits = request.nextUrl.searchParams.get("includeUnits");
  const canViewAllUnits =
    actor !== null && ["caretaker", "custodian", "system-admin", "admin"].includes(actor.role);
  const includeAllUnits = includeUnits === "all" && canViewAllUnits;
  const units =
    includeUnits === "0"
      ? []
      : await Unit.find({
          propertyId: id,
          // Visitors and tenants see units on the market; a unit reserved after a
          // visit stays visible only to the tenant it is held for.
          ...(includeAllUnits
            ? {}
            : {
                status: "available",
                $or: [
                  { reservedUntil: null },
                  { reservedUntil: { $lte: new Date() } },
                  ...(actor ? [{ reservedForUserId: actor._id }] : []),
                ],
              }),
          deletedAt: null,
        })
          .select(
            "name letter floorId floorLevel floorLabel blockId blockName rent beds baths area status layout hasDsq houseStyle storeys spanFloors features photos kitchen ensuites",
          )
          .sort({ floorLevel: 1, name: 1 })
          .lean();

  // A unit with an approved broker is listed in their name, and applying for
  // it credits them (decisions 2026-12-02).
  const brokers =
    isBrokerBidsEnabled() && units.length > 0
      ? await brokersForUnits(
          units.map((u) => ({ _id: u._id, propertyId: id, blockId: u.blockId })),
        )
      : null;
  // Each unit's rent through the full chain (unit, floor, block, type, property).
  const priced = units.map((u) => ({
    ...u,
    effectiveRent: unitRentAt({ ...u, propertyId: id } as never, property as never),
  }));
  const unitsOut = brokers
    ? priced.map((u) => {
        const broker = brokers.get(String(u._id));
        return broker ? { ...u, broker: { name: broker.name, shareCode: broker.shareCode } } : u;
      })
    : priced;

  const staff = await getPropertyStaffIds(id);
  return NextResponse.json({ data: { ...property, ...staff, units: unitsOut } });
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid property id" }, { status: 400 });
  }

  await connectToDatabase();
  const property = await Property.findById(id).lean();
  if (!property) {
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  }

  const authError = await requirePermission(request, "property:edit", {
    resource: { ...property, propertyId: String(property._id) },
  });
  if (authError) return authError;

  const body = await readJsonBody(request);
  const parsed = propertyUpdate.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid property payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  if (parsed.data.type) {
    const propertyType = parsed.data.type.trim().toLowerCase();
    if (!(await isActivePropertyTypeKey(propertyType))) {
      return NextResponse.json({ error: "Unknown property type" }, { status: 400 });
    }
    parsed.data.type = propertyType;
  }

  const actor = await authenticateSession(request);
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const actorDoc = await User.findById(actor.userId).select("role").lean();
  let canManageStaffAssignments =
    actorDoc !== null &&
    actorDoc !== undefined &&
    (isFullControlRole(actorDoc.role) || actorDoc.role === "custodian");
  if (!canManageStaffAssignments && actorDoc?.role === "admin") {
    const adminScope = await getAdminAssignmentScope(
      actor.userId,
      "property:manage" as unknown as Action,
    );
    canManageStaffAssignments = adminScope.assignedPropertyIds.includes(id);
  }

  const updateData = { ...parsed.data };
  if (
    !canManageStaffAssignments &&
    (updateData.caretakerIds !== undefined || updateData.custodianIds !== undefined)
  ) {
    return NextResponse.json(
      { error: "You cannot assign caretakers or custodians to a property" },
      { status: 403 },
    );
  }
  if (updateData.caretakerIds !== undefined || updateData.custodianIds !== undefined) {
    // Staff already assigned to this property stay eligible even if their
    // account has since been deactivated.
    const retainedStaff = await getPropertyStaffIds(id);
    // The owner's team, and the team of the property's manager (decision 2026-12-03).
    const manager = await activeAppointmentFor(id);
    const assignmentError = await validatePropertyStaffAssignments(
      [property.ownerId, manager?.managerUserId ?? ""],
      {
        caretakerIds: updateData.caretakerIds,
        custodianIds: updateData.custodianIds,
      },
      retainedStaff,
    );
    if (assignmentError) {
      return NextResponse.json({ error: assignmentError }, { status: 400 });
    }
  }
  if (updateData.amenities) {
    updateData.amenities = normalizeAmenities(updateData.amenities);
  }

  const requestedCaretakerIds = updateData.caretakerIds;
  const requestedCustodianIds = updateData.custodianIds;
  delete updateData.caretakerIds;
  delete updateData.custodianIds;

  // Find a Home: publishing goes through the automatic check (client decision 2026-12-03).
  const systemAdmin = actorDoc?.role === "system-admin";
  let step = publishStep({
    systemAdmin,
    before: property,
    wantsPublished: updateData.published,
    fieldsChanged: checkedFieldsChanged(property, updateData),
  });
  // Nothing goes public until Custodian Homes has verified the owner (decision
  // 2026-12-03). The other changes are still saved. A home already public is
  // checked like any other, so its photos and words can't change unseen.
  let verificationRequired = false;
  if (
    step === "check" &&
    !property.published &&
    !(await ownerCanPublish(String(property.ownerId ?? "")))
  ) {
    step = "none";
    verificationRequired = true;
  }
  if (step !== "admin") delete updateData.published;
  const updateDoc: Record<string, unknown> = { ...updateData };
  // New photos: the nightly job fingerprints them, published or not.
  if (updateData.images) updateDoc["listingCheck.photosIndexedAt"] = null;
  if (step === "admin") {
    Object.assign(updateDoc, {
      "listingCheck.status": updateData.published ? "approved" : "none",
      "listingCheck.reasons": [],
      "listingCheck.reviewedByUserId": actor.userId,
      "listingCheck.reviewedAt": new Date(),
      "listingCheck.hold": false,
    });
  }

  let updated = await Property.findOneAndUpdate({ _id: id }, updateDoc, {
    returnDocument: "after",
    runValidators: true,
  }).lean();
  if (!updated) {
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  }

  if (requestedCaretakerIds !== undefined || requestedCustodianIds !== undefined) {
    await syncPropertyStaffAssignments({
      propertyId: id,
      caretakerIds: requestedCaretakerIds ?? [],
      custodianIds: requestedCustodianIds ?? [],
      grantedByUserId: actor.userId,
    });
  }

  let check: { passed: boolean } | null = null;
  if (step === "check" || step === "withdraw") {
    if (step === "check") {
      check = await checkAndPublish(updated, { userId: actor.userId, role: actorDoc?.role ?? "" });
    } else {
      await withdrawListing(id);
    }
    updated = (await Property.findById(id).lean()) ?? updated;
  }

  return NextResponse.json({
    data: updated,
    listingCheck: { ...listingCheckView(updated), passed: check?.passed ?? null },
    ...(verificationRequired
      ? { verificationRequired: true, verificationMessage: VERIFICATION_REQUIRED_MESSAGE }
      : {}),
  });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid property id" }, { status: 400 });
  }

  await connectToDatabase();
  const property = await Property.findById(id).lean();
  if (!property) {
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  }

  const authError = await requirePermission(request, "property:delete", {
    resource: { ...property, propertyId: String(property._id) },
  });
  if (authError) return authError;

  const referencingTenant = await Tenant.exists({ propertyId: id });
  if (referencingTenant) {
    return NextResponse.json(
      { error: "Property is in use by tenants and cannot be deleted" },
      { status: 409 },
    );
  }

  await asSoftDeleteModel(Property).softDeleteById(id);
  await asSoftDeleteModel(Unit).softDeleteMany({ propertyId: id });
  // A deleted property has no manager any more (decision 2026-12-03).
  const actorId = (await authenticateSession(request))?.userId ?? "";
  await closeAppointmentsForProperty(id, actorId).catch((error) =>
    console.error("[properties] could not close the manager appointment", error),
  );
  return NextResponse.json({ data: property });
}
