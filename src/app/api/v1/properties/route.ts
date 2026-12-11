import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { normalizeAmenities } from "@/lib/amenities";
import { authenticateSession } from "@/lib/auth-scope";
import { CURRENCY_CODES, countryCurrency, isBillingCurrencyFor } from "@/lib/currency";
import { UNIT_PURPOSES } from "@/lib/domain-enums";
import {
  DuplexLayoutError,
  normalizeUnitDuplex,
  normalizeUpperFloorMode,
} from "@/lib/duplex-layout";
import { PUBLIC_EDGE_CACHE } from "@/lib/edge-cache";
import { normalizeUnitPlans } from "@/lib/floor-units";
import { HOME_COUNTRY_CODES } from "@/lib/home-countries";
import {
  getAssignedPropertyIds,
  getManagedOwnerId,
  getPropertyStaffMap,
} from "@/lib/managed-owner";
import { connectToDatabase } from "@/lib/mongoose";
import { buildPaginationResult, parsePagination } from "@/lib/pagination";
import { type Action, getStaffAssignmentScope, requirePermission } from "@/lib/permissions";
import { computeIdentityHash, findDuplicateCandidates } from "@/lib/property-identity";
import {
  syncPropertyStaffAssignments,
  validatePropertyStaffAssignments,
} from "@/lib/property-staff";
import { isActivePropertyTypeKey } from "@/lib/property-type-store";
import { publicErrorMessage } from "@/lib/public-error";
import { PUBLIC_PROPERTY_FIELDS } from "@/lib/public-property";
import {
  layoutRentsInput,
  MAX_UNITS_PER_PROPERTY,
  propertyBlocksInput,
  structureProblems,
} from "@/lib/schemas/structure";
import { getTeamOwnerIds, teamPrivilegesFor } from "@/lib/team-privileges";
import { withUnitCounts } from "@/lib/unit-counts";
import { buildUnitInserts, countRequestedUnits, validateBlockLayouts } from "@/lib/units";
import { isPropertyImageUrl, MAX_PROPERTY_IMAGES, PROPERTY_IMAGE_ERROR } from "@/lib/upload-rules";
import { Block } from "@/models/Block";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

/** Full permission set granted to the admin who creates a property. */
const ADMIN_PROPERTY_CREATOR_PERMISSIONS = [
  "property:read",
  "property:create",
  "property:claim",
  "property:edit",
  "property:delete",
  "unit:read",
  "unit:manage",
  "custodian:manage",
  "tenant:manage",
  "move-request:create",
  "move-request:manage",
  "application:manage",
  "lease:manage",
  "invoice:read",
  "invoice:manage",
  "invoice:mark-paid",
  "invoice:generate",
  "lead:manage",
  "lead:read",
  "notification:read-own",
  "notification:manage",
  "settings:read",
  "settings:write",
  "complaint:read-own",
  "complaint:create",
  "complaint:manage",
  "chat:read-own",
  "chat:send",
  "chat:manage",
  "announcement:read",
  "announcement:manage",
  "document:read-own",
  "document:manage",
  "assignment:read",
  "assignment:grant",
  "assignment:revoke",
  "ownership:read",
  "audit:read",
];

const propertyInput = z.object({
  title: z.string().max(150).trim().min(1),
  type: z.string().trim().min(1).optional(),
  location: z.string().trim().min(1),
  country: z.enum(HOME_COUNTRY_CODES, { message: "Choose a country from the list" }).optional(),
  // The country's currency or USD (client decision 2026-12-11); defaults to the country's.
  currency: z.enum(CURRENCY_CODES, { message: "Choose a currency from the list" }).optional(),
  price: z.coerce.number().nonnegative(),
  beds: z.coerce.number().int().nonnegative(),
  baths: z.coerce.number().int().nonnegative(),
  area: z.coerce.number().nonnegative().optional(),
  images: z
    .array(z.string().trim().refine(isPropertyImageUrl, PROPERTY_IMAGE_ERROR))
    .max(MAX_PROPERTY_IMAGES, `Up to ${MAX_PROPERTY_IMAGES} photos`)
    .optional(),
  amenities: z.array(z.string()).optional(),
  status: z.enum(["available", "occupied", "maintenance"]).optional(),
  dateCompleted: z.coerce.date().nullable().optional(),
  // A whole property is never "parking" (that is a floor use).
  purpose: z.enum(UNIT_PURPOSES).optional().default("residential"),
  caretakerIds: z.array(z.string()).optional(),
  custodianIds: z.array(z.string()).optional(),
  targetOwnerId: z.string().optional(),
  description: z.string().max(5000).optional(),
  blocks: propertyBlocksInput.optional(),
  // Rent for each type of home (client sketch review, 2026-12-11).
  layoutRents: layoutRentsInput.optional(),
});

export async function GET(request: NextRequest) {
  const { page, limit } = parsePagination({
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
  });
  const skip = (page - 1) * limit;
  const searchParams = request.nextUrl.searchParams;
  const ownerId = searchParams.get("ownerId");
  const caretakerId = searchParams.get("caretakerId");
  const status = searchParams.get("status");

  await connectToDatabase();

  const authUser = await authenticateSession(request);

  const publicScope = searchParams.get("scope") === "public";
  const publicListing = async () => {
    const available = await Promise.all([
      Property.find({ status: "available", published: true })
        .select(PUBLIC_PROPERTY_FIELDS)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Property.countDocuments({ status: "available", published: true }),
    ]);
    return NextResponse.json(
      buildPaginationResult(await withUnitCounts(available[0]), available[1], page, limit),
      // `?scope=public` is the same for everyone (public pages ask for it whoever is
      // signed in), so the edge may serve it. Plain requests are not cached: signed-in
      // staff use the same URL for their own lists.
      publicScope ? { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } } : undefined,
    );
  };

  // Public pages ask for the public listing whoever is signed in.
  if (!authUser || publicScope) {
    return publicListing();
  }

  const actorDoc = await User.findById(authUser.userId).select("role isActive").lean();
  if (!actorDoc?.isActive) {
    return publicListing();
  }

  // Only staff roles get a portfolio list. Everyone else (tenants, members,
  // brokers) gets the public listing; the unscoped list below is for the
  // system administrator alone.
  if (!["admin", "custodian", "caretaker", "system-admin"].includes(actorDoc.role)) {
    return publicListing();
  }

  const filter: Record<string, unknown> = {};
  if (actorDoc.role === "admin") {
    const now = new Date();
    const assignments = await ManagementAssignment.find({
      principalUserId: authUser.userId,
      accessRole: "admin",
      status: "active",
    }).lean();
    const activeReadAssignments = assignments.filter(
      (assignment) =>
        assignment.permissions.includes("property:read") &&
        (!assignment.startsAt || assignment.startsAt <= now) &&
        (!assignment.endsAt || assignment.endsAt > now),
    );
    const propertyIds = [
      ...new Set(activeReadAssignments.map((assignment) => assignment.propertyId)),
    ];
    filter._id = { $in: propertyIds };
    if (ownerId) filter.ownerId = ownerId;
    if (status) filter.status = status;

    const [properties, total] = await Promise.all([
      Property.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Property.countDocuments(filter),
    ]);

    const scopedProperties = properties.map((property) => {
      const propertyAssignments = activeReadAssignments.filter(
        (assignment) => assignment.propertyId === String(property._id),
      );
      if (propertyAssignments.some((assignment) => assignment.scopeType === "property")) {
        return property;
      }

      const blockIds = new Set(
        propertyAssignments
          .filter((assignment) => assignment.scopeType === "block" && assignment.blockId)
          .map((assignment) => assignment.blockId),
      );
      return {
        ...property,
        blocks: blockIds.size
          ? (property.blocks ?? []).filter((block: { _id?: unknown }) =>
              blockIds.has(String(block._id)),
            )
          : [],
        caretakerIds: [],
        custodianIds: [],
      };
    });

    const staffMap = await getPropertyStaffMap(
      scopedProperties.map((property) => String(property._id)),
    );
    const withStaff = scopedProperties.map((property) => ({
      ...property,
      ...(staffMap.get(String(property._id)) ?? { caretakerIds: [], custodianIds: [] }),
    }));
    return NextResponse.json(
      buildPaginationResult(await withUnitCounts(withStaff), total, page, limit),
    );
  } else if (actorDoc.role === "custodian" || actorDoc.role === "caretaker") {
    // Assignment-only scoping: staff without an active assignment see nothing.
    const staffScope = await getStaffAssignmentScope(
      authUser.userId,
      actorDoc.role,
      "property:read" as unknown as Action,
    );
    filter._id = { $in: staffScope.hasAssignments ? staffScope.assignedPropertyIds : [] };
    if (actorDoc.role === "custodian" && caretakerId) {
      const caretakerPropertyIds = await getAssignedPropertyIds(caretakerId, "caretaker");
      filter._id = {
        $in: (filter._id as { $in: string[] }).$in.filter((id) =>
          caretakerPropertyIds.includes(id),
        ),
      };
    }
    if (status) filter.status = status;
  } else if (actorDoc.role === "system-admin") {
    if (ownerId) filter.ownerId = ownerId;
    if (caretakerId) {
      filter._id = { $in: await getAssignedPropertyIds(caretakerId, "caretaker") };
    }
    if (status) filter.status = status;
  } else {
    return publicListing();
  }

  const [properties, total] = await Promise.all([
    Property.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Property.countDocuments(filter),
  ]);

  const staffMap = await getPropertyStaffMap(properties.map((property) => String(property._id)));
  const withStaff = properties.map((property) => ({
    ...property,
    ...(staffMap.get(String(property._id)) ?? { caretakerIds: [], custodianIds: [] }),
  }));

  return NextResponse.json(
    buildPaginationResult(await withUnitCounts(withStaff), total, page, limit),
  );
}

export async function POST(request: NextRequest) {
  const authError = await requirePermission(request, "property:create");
  if (authError) return authError;

  const body = await readJsonBody(request);
  const parsed = propertyInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid property payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const propertyType = parsed.data.type?.trim().toLowerCase();
  if (propertyType) {
    if (!(await isActivePropertyTypeKey(propertyType))) {
      return NextResponse.json({ error: "Unknown property type" }, { status: 400 });
    }
    parsed.data.type = propertyType;
  }

  const authUser = await authenticateSession(request);
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const user = await User.findById(authUser.userId).select("-passwordHash").lean();
  if (!user?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  for (const [field, ids] of [
    ["caretakerIds", parsed.data.caretakerIds],
    ["custodianIds", parsed.data.custodianIds],
  ] as const) {
    if (ids && new Set(ids).size !== ids.length) {
      return NextResponse.json(
        { error: `${field} cannot contain duplicate user IDs` },
        { status: 400 },
      );
    }
  }

  const actorId = String(user._id);
  const caretakerIds = parsed.data.caretakerIds ? [...parsed.data.caretakerIds] : [];
  const custodianIds = parsed.data.custodianIds ? [...parsed.data.custodianIds] : [];
  let ownerId = "";

  if (user.role === "admin") {
    ownerId = actorId;
  } else if (user.role === "system-admin") {
    const targetOwnerId = parsed.data.targetOwnerId;
    if (!targetOwnerId) {
      return NextResponse.json(
        { error: "targetOwnerId is required when creating a property as system-admin" },
        { status: 400 },
      );
    }
    const targetOwner = await User.findOne({
      _id: targetOwnerId,
      role: "admin",
      isActive: true,
    })
      .select("_id")
      .lean();
    if (!targetOwner) {
      return NextResponse.json(
        { error: "targetOwnerId must reference an active owner" },
        { status: 400 },
      );
    }
    ownerId = targetOwnerId;
  } else if (user.role === "caretaker") {
    if (caretakerIds.length > 0 || custodianIds.length > 0) {
      return NextResponse.json(
        { error: "Caretakers cannot assign caretakers or custodians to a property" },
        { status: 403 },
      );
    }
    // An agent on several owners' teams (decision 2026-12-10) names the owner
    // (`targetOwnerId`), who must have switched "create property" on for them.
    const teamOwners = await getTeamOwnerIds(String(user._id));
    let managingOwnerId = "";
    if (teamOwners.length > 1) {
      const target = parsed.data.targetOwnerId ?? "";
      if (!target) {
        return NextResponse.json(
          { error: "Choose the owner this property belongs to." },
          { status: 400 },
        );
      }
      if (!teamOwners.includes(target)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const ownerSwitches = (await teamPrivilegesFor([actorId], [target])).get(actorId) ?? [];
      if (!ownerSwitches.includes("create_property")) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      managingOwnerId = target;
    } else {
      managingOwnerId = await getManagedOwnerId(String(user._id));
    }
    if (!managingOwnerId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const managingOwner = await User.findOne({
      _id: managingOwnerId,
      role: "admin",
      isActive: true,
    })
      .select("_id")
      .lean();
    if (!managingOwner) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    ownerId = managingOwnerId;
    caretakerIds.push(actorId);
  } else if (user.role === "custodian") {
    const managingOwnerId = await getManagedOwnerId(String(user._id));
    if (!managingOwnerId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const managingOwner = await User.findOne({
      _id: managingOwnerId,
      role: "admin",
      isActive: true,
    })
      .select("_id")
      .lean();
    if (!managingOwner) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    ownerId = managingOwnerId;
  } else {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const uniqueCaretakerIds = [...new Set(caretakerIds)];
  const uniqueCustodianIds = [...new Set(custodianIds)];
  const assignmentError = await validatePropertyStaffAssignments(ownerId, {
    caretakerIds: uniqueCaretakerIds,
    custodianIds: uniqueCustodianIds,
  });
  if (assignmentError) {
    return NextResponse.json({ error: assignmentError }, { status: 400 });
  }

  const inputBlocks = parsed.data.blocks ?? [];
  // Floors without their own use take the property's (shops never run up into homes).
  const useProblem = structureProblems(inputBlocks, parsed.data.purpose)[0];
  if (useProblem) {
    return NextResponse.json({ error: useProblem }, { status: 400 });
  }
  const layoutError = validateBlockLayouts(inputBlocks, parsed.data.purpose);
  if (layoutError) {
    return NextResponse.json({ error: layoutError }, { status: 400 });
  }
  if (countRequestedUnits(inputBlocks) > MAX_UNITS_PER_PROPERTY) {
    return NextResponse.json(
      { error: `A property may have at most ${MAX_UNITS_PER_PROPERTY} units` },
      { status: 400 },
    );
  }

  const country = parsed.data.country ?? "KE";
  if (parsed.data.currency && !isBillingCurrencyFor(country, parsed.data.currency)) {
    return NextResponse.json(
      { error: "A property can bill in its country's currency or USD." },
      { status: 400 },
    );
  }
  const createData = {
    ...parsed.data,
    currency: parsed.data.currency ?? countryCurrency(country),
  };
  delete createData.targetOwnerId;
  delete createData.caretakerIds;
  delete createData.custodianIds;
  delete createData.blocks;
  createData.amenities = normalizeAmenities(parsed.data.amenities ?? []);

  const identityHash = computeIdentityHash(parsed.data.title, parsed.data.location);

  const property = await Property.create({
    ...createData,
    ownerId,
    createdById: actorId,
    published: false,
    identityHash,
    blocks: inputBlocks.map((block, order) => ({
      name: block.name,
      order,
      rentOverride: block.rentOverride ?? null,
      purpose: block.purpose ?? null,
      duplex: block.duplex ?? false,
      numbering: block.numbering ?? "letters",
      kind: block.kind ?? "building",
      unitPrefix: block.unitPrefix ?? "",
      floors: block.floors.map((floor) => ({
        level: floor.level,
        label: floor.label ?? "",
        unitsPerFloor: floor.unitsPerFloor ?? 0,
        rentOverride: floor.rentOverride ?? null,
        purpose: floor.purpose ?? null,
        duplex: floor.duplex ?? null,
        unitDuplex: normalizeUnitDuplex(floor.unitDuplex, floor.unitsPerFloor ?? 0),
        upperFloorMode: normalizeUpperFloorMode(floor.upperFloorMode),
        special: floor.special ?? null,
        unitLayout: floor.unitLayout ?? null,
        unitArea: floor.unitArea ?? null,
        spanLevels: floor.spanLevels ?? 2,
        bedsPerRoom: floor.bedsPerRoom ?? 1,
        dsq: floor.dsq ?? "none",
        houseStyle: floor.houseStyle ?? null,
        houseStoreys: floor.houseStoreys ?? null,
        unitCode: floor.unitCode ?? "",
        unitPlans: normalizeUnitPlans(floor.unitPlans, floor.unitsPerFloor ?? 0),
      })),
    })),
  });

  const propertyId = String(property._id);

  // Phase 2: dual-write blocks to the standalone Block collection.
  const savedBlocks = (property.blocks ?? []) as Array<{
    _id: unknown;
    name: string;
    order: number;
    rentOverride?: number | null;
    purpose?: string | null;
  }>;
  if (savedBlocks.length > 0) {
    const blockDocs = savedBlocks.map((block) => ({
      propertyId,
      name: block.name,
      order: block.order,
      rentOverride: block.rentOverride ?? null,
      purpose: block.purpose ?? null,
      duplex: (block as { duplex?: boolean }).duplex ?? false,
      legacyEmbeddedId: String(block._id),
    }));
    await Block.insertMany(blockDocs, { ordered: false });
  }

  // Phase 2: auto-create a property-scoped ManagementAssignment for admin creators.
  if (user.role === "admin") {
    await ManagementAssignment.create({
      principalUserId: actorId,
      accessRole: "admin",
      scopeType: "property",
      propertyId,
      permissions: ADMIN_PROPERTY_CREATOR_PERMISSIONS,
      status: "active",
      grantedByUserId: actorId,
      grantedAt: new Date(),
      source: "system",
    });
  }

  // Assignment rows are the only authorization source: mirror the staff lists
  // the client sent (caretaker privileges derive their permissions).
  await syncPropertyStaffAssignments({
    propertyId,
    caretakerIds: uniqueCaretakerIds,
    custodianIds: uniqueCustodianIds,
    grantedByUserId: actorId,
  });

  let unitsCreated = 0;
  if (inputBlocks.length > 0) {
    try {
      const unitDocs = buildUnitInserts(
        propertyId,
        ownerId,
        property.blocks as unknown as Parameters<typeof buildUnitInserts>[2],
        inputBlocks,
        parsed.data.purpose,
      );
      if (unitDocs.length > 0) {
        await Unit.insertMany(unitDocs, { ordered: false });
        unitsCreated = unitDocs.length;
      }
    } catch (error) {
      // Structure generation failed — roll the property back so the client can
      // retry with a valid structure.
      await Property.deleteOne({ _id: property._id });
      const message = publicErrorMessage(error, "Failed to generate units", [DuplexLayoutError]);
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  // Phase 2: check for duplicate candidates (soft signal — not a block).
  const duplicateCandidates = await findDuplicateCandidates(
    parsed.data.title,
    parsed.data.location,
    propertyId,
  );

  return NextResponse.json({ data: property, unitsCreated, duplicateCandidates }, { status: 201 });
}
