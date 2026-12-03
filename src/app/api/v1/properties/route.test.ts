/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLIC_PROPERTY_FIELDS } from "@/lib/public-property";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId, makeProperty, makeUser } from "@/test/utils/factories";
import {
  buildQuery,
  getModelStubs,
  mockStaffPortfolio,
  resetModelStubs,
} from "@/test/utils/model-mocks";

vi.mock("@/models/TeamMembership", () => ({ TeamMembership: getModelStubs().teamMembership }));
vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/audit", () => ({
  writeAuditEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/Block", () => ({ Block: getModelStubs().block }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));

import { GET, POST } from "@/app/api/v1/properties/route";

const { user, property, unit, managementAssignment, block, teamMembership } = getModelStubs();

const OWNER_ID = makeObjectId("admin");
const CARETAKER_ID = makeObjectId("caretaker");
const OTHER_OWNER_ID = makeObjectId("other-owner");
const PROPERTY_ID = makeObjectId("property");

const validPropertyBody = {
  title: "Sunset Villa",
  location: "Kilimani, Nairobi",
  price: 45000,
  beds: 2,
  baths: 1,
};

const validCreatedProperty = makeProperty({
  _id: makeObjectId("p1"),
  ownerId: OWNER_ID,
  createdById: OWNER_ID,
});

beforeEach(() => {
  resetModelStubs();
});

it("owner create assigns an active owner-scoped custodian", async () => {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
  // The custodian accepted a team request from this owner.
  teamMembership.find.mockImplementation((filter: Record<string, unknown>) =>
    buildQuery(filter.role === "custodian" ? [{ memberUserId: makeObjectId("custodian") }] : []),
  );
  user.find.mockReturnValue(buildQuery([{ _id: makeObjectId("custodian") }]));
  property.create.mockResolvedValue(
    makeProperty({
      _id: makeObjectId("p-assigned"),
      ownerId: OWNER_ID,
    }),
  );
  const custodianId = makeObjectId("custodian");

  const res = await POST(
    buildRequest("/api/v1/properties", {
      method: "POST",
      token: signToken(OWNER_ID),
      body: { ...validPropertyBody, custodianIds: [custodianId] },
    }),
  );

  expect(res.status).toBe(201);
  expect(user.find).toHaveBeenCalledWith({
    _id: { $in: [custodianId] },
    role: "custodian",
  });
});

it("refuses to assign a custodian who is not on the owner's team", async () => {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
  user.find.mockReturnValue(buildQuery([{ _id: makeObjectId("custodian") }]));

  const res = await POST(
    buildRequest("/api/v1/properties", {
      method: "POST",
      token: signToken(OWNER_ID),
      body: { ...validPropertyBody, custodianIds: [makeObjectId("custodian")] },
    }),
  );

  expect(res.status).toBe(400);
  expect((await res.json()).error).toMatch(/team request/);
  expect(property.create).not.toHaveBeenCalled();
});

it("rejects duplicate staff IDs when creating a property", async () => {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
  const caretakerId = makeObjectId("caretaker");

  const res = await POST(
    buildRequest("/api/v1/properties", {
      method: "POST",
      token: signToken(OWNER_ID),
      body: { ...validPropertyBody, caretakerIds: [caretakerId, caretakerId] },
    }),
  );

  expect(res.status).toBe(400);
  expect(property.create).not.toHaveBeenCalled();
});

it("rejects caretaker assignment to another owner's property", async () => {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
  user.find.mockReturnValue(buildQuery([]));

  const res = await POST(
    buildRequest("/api/v1/properties", {
      method: "POST",
      token: signToken(OWNER_ID),
      body: { ...validPropertyBody, caretakerIds: [CARETAKER_ID] },
    }),
  );

  expect(res.status).toBe(400);
  expect(property.create).not.toHaveBeenCalled();
});

it("caretakers cannot submit staff assignments when creating a property", async () => {
  const caretaker = makeUser({
    _id: CARETAKER_ID,
    role: "caretaker",
    privileges: ["create_property"],
  });
  user.findById.mockReturnValue(buildQuery(caretaker));

  const res = await POST(
    buildRequest("/api/v1/properties", {
      method: "POST",
      token: signToken(CARETAKER_ID),
      body: { ...validPropertyBody, custodianIds: [makeObjectId("custodian")] },
    }),
  );

  expect(res.status).toBe(403);
  expect(property.create).not.toHaveBeenCalled();
});

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

describe("GET /api/v1/properties", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("returns only available properties with the public projection when anonymous", async () => {
    const publicDocs = [
      makeProperty({ _id: makeObjectId("p1"), title: "One" }),
      makeProperty({ _id: makeObjectId("p2"), title: "Two" }),
    ];
    // Public projection means identity fields are dropped server-side.
    const chain = buildQuery(
      publicDocs.map((d) => ({
        ...d,
        ownerId: undefined,
        createdById: undefined,
      })),
    );
    property.find.mockReturnValue(chain);
    property.countDocuments.mockResolvedValue(2);

    const res = await GET(buildRequest("/api/v1/properties"));
    expect(res.status).toBe(200);
    const body = await json(res);

    expect(property.find).toHaveBeenCalledWith({ status: "available", published: true });
    expect(property.countDocuments).toHaveBeenCalledWith({ status: "available", published: true });
    expect(chain.select).toHaveBeenCalledWith(PUBLIC_PROPERTY_FIELDS);
    expect(chain.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(chain.skip).toHaveBeenCalledWith(0);
    expect(chain.limit).toHaveBeenCalledWith(10);

    expect(body.data).toHaveLength(2);
    expect(body.pagination).toMatchObject({ page: 1, limit: 10, total: 2, totalPages: 1 });
    for (const item of body.data as Array<Record<string, unknown>>) {
      expect(item.ownerId).toBeUndefined();
      expect(item.caretakerIds).toBeUndefined();
      expect(item.custodianIds).toBeUndefined();
      expect(item.createdById).toBeUndefined();
    }
    // anonymous requests ignore identity query filters entirely
    property.find.mockClear();
    await GET(buildRequest("/api/v1/properties?ownerId=someone"));
    expect(property.find).toHaveBeenCalledWith({ status: "available", published: true });
  });

  it("returns all properties for an authenticated owner with no filters", async () => {
    const ownerDoc = makeUser({ _id: OWNER_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(ownerDoc));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["property:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    const owned = [makeProperty({ _id: PROPERTY_ID })];
    property.find.mockReturnValue(buildQuery(owned));
    property.countDocuments.mockResolvedValue(1);

    const res = await GET(buildRequest("/api/v1/properties", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(managementAssignment.find).toHaveBeenCalledWith({
      principalUserId: OWNER_ID,
      accessRole: "admin",
      status: "active",
    });
    expect(property.find).toHaveBeenCalledWith({ _id: { $in: [PROPERTY_ID] } });
    expect(body.data).toHaveLength(1);
  });

  it("scopes an admin to assigned properties and blocks", async () => {
    const adminId = makeObjectId("assigned-admin");
    const assignedPropertyId = makeObjectId("assigned-property");
    const assignedBlockId = makeObjectId("assigned-block");
    const otherBlockId = makeObjectId("other-block");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: adminId, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "admin",
          scopeType: "block",
          propertyId: assignedPropertyId,
          blockId: assignedBlockId,
          permissions: ["property:read"],
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
          status: "active",
        },
      ]),
    );
    const propertyDoc = Object.assign(makeProperty({ _id: assignedPropertyId }), {
      blocks: [
        { _id: assignedBlockId, name: "Assigned block", floors: [] },
        { _id: otherBlockId, name: "Other block", floors: [] },
      ],
    });
    property.find.mockReturnValue(buildQuery([propertyDoc]));
    property.countDocuments.mockResolvedValue(1);

    const res = await GET(buildRequest("/api/v1/properties", { token: signToken(adminId) }));

    expect(res.status).toBe(200);
    expect(managementAssignment.find).toHaveBeenCalledWith({
      principalUserId: adminId,
      accessRole: "admin",
      status: "active",
    });
    expect(property.find).toHaveBeenCalledWith({ _id: { $in: [assignedPropertyId] } });
    const body = await json(res);
    expect(body.data).toMatchObject([
      {
        _id: assignedPropertyId,
        blocks: [{ _id: assignedBlockId, name: "Assigned block", floors: [] }],
      },
    ]);
  });

  it("applies ownerId and status filters for authenticated requests", async () => {
    const actorId = makeObjectId("system-admin");
    const actorDoc = makeUser({ _id: actorId, role: "system-admin" });
    user.findById.mockReturnValue(buildQuery(actorDoc));
    property.find.mockReturnValue(buildQuery([]));
    property.countDocuments.mockResolvedValue(0);

    const res = await GET(
      buildRequest("/api/v1/properties?status=available&ownerId=abc123", {
        token: signToken(actorId),
      }),
    );
    expect(res.status).toBe(200);
    expect(property.find).toHaveBeenCalledWith({ status: "available", ownerId: "abc123" });
  });

  it("treats a signed-in tenant like anonymous (published + available only)", async () => {
    const tenantActor = makeUser({ _id: makeObjectId("tenant"), role: "tenant" });
    user.findById.mockReturnValue(buildQuery(tenantActor));
    property.find.mockReturnValue(buildQuery([]));
    property.countDocuments.mockResolvedValue(0);

    const res = await GET(
      buildRequest("/api/v1/properties?ownerId=someone", { token: signToken(tenantActor._id) }),
    );
    expect(res.status).toBe(200);
    expect(property.find).toHaveBeenCalledWith({ status: "available", published: true });
    expect(property.countDocuments).toHaveBeenCalledWith({ status: "available", published: true });
  });

  it.each(["member", "broker"] as const)(
    "a signed-in %s gets the public listing, never every property",
    async (role) => {
      const actor = makeUser({ _id: makeObjectId(role), role });
      user.findById.mockReturnValue(buildQuery(actor));
      property.find.mockReturnValue(buildQuery([]));
      property.countDocuments.mockResolvedValue(0);

      const res = await GET(
        buildRequest("/api/v1/properties?ownerId=someone", { token: signToken(actor._id) }),
      );
      expect(res.status).toBe(200);
      expect(property.find).toHaveBeenCalledWith({ status: "available", published: true });
    },
  );

  it("scopes a signed-in caretaker to assigned properties only", async () => {
    const caretaker = makeUser({
      _id: CARETAKER_ID,
      role: "caretaker",
      privileges: ["edit_property"],
    });
    user.findById.mockReturnValue(buildQuery(caretaker));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "caretaker",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["property:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    property.find.mockReturnValue(buildQuery([]));
    property.countDocuments.mockResolvedValue(0);

    const res = await GET(
      buildRequest("/api/v1/properties?status=available", { token: signToken(CARETAKER_ID) }),
    );
    expect(res.status).toBe(200);
    expect(managementAssignment.find).toHaveBeenCalledWith({
      principalUserId: CARETAKER_ID,
      accessRole: "caretaker",
      status: "active",
    });
    expect(property.find).toHaveBeenCalledWith({
      _id: { $in: [PROPERTY_ID] },
      status: "available",
    });
    expect(property.countDocuments).toHaveBeenCalledWith({
      _id: { $in: [PROPERTY_ID] },
      status: "available",
    });
  });

  it("lets a system-admin see all properties and honor query filters", async () => {
    const admin = makeUser({ _id: makeObjectId("admin"), role: "system-admin" });
    user.findById.mockReturnValue(buildQuery(admin));
    property.find.mockReturnValue(buildQuery([]));
    property.countDocuments.mockResolvedValue(0);

    await GET(
      buildRequest("/api/v1/properties?ownerId=abc&status=occupied", {
        token: signToken(admin._id),
      }),
    );
    expect(property.find).toHaveBeenCalledWith({ ownerId: "abc", status: "occupied" });
  });

  it("applies caretakerId filter via the caretakerIds multikey", async () => {
    const caretaker = makeUser({
      _id: CARETAKER_ID,
      role: "caretaker",
      privileges: [],
    });
    user.findById.mockReturnValue(buildQuery(caretaker));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "caretaker",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["property:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    property.find.mockReturnValue(buildQuery([]));
    property.countDocuments.mockResolvedValue(0);

    await GET(
      buildRequest("/api/v1/properties?caretakerId=c1", { token: signToken(CARETAKER_ID) }),
    );
    expect(managementAssignment.find).toHaveBeenCalledWith({
      principalUserId: CARETAKER_ID,
      accessRole: "caretaker",
      status: "active",
    });
    expect(property.find).toHaveBeenCalledWith({ _id: { $in: [PROPERTY_ID] } });
  });

  it("keeps custodians scoped to their owner's full portfolio", async () => {
    const custodianId = makeObjectId("custodian");
    const custodian = makeUser({
      _id: custodianId,
      role: "custodian",
    });
    user.findById.mockReturnValue(buildQuery(custodian));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "custodian",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["property:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    property.find.mockReturnValue(buildQuery([]));
    property.countDocuments.mockResolvedValue(0);

    await GET(
      buildRequest("/api/v1/properties", {
        token: signToken(custodianId),
        query: { caretakerId: CARETAKER_ID },
      }),
    );

    expect(managementAssignment.find).toHaveBeenCalledWith({
      principalUserId: custodianId,
      accessRole: "custodian",
      status: "active",
    });
    expect(property.find).toHaveBeenCalledWith({
      _id: { $in: [PROPERTY_ID] },
    });
  });
});

describe("POST /api/v1/properties", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("401 when unauthenticated", async () => {
    const res = await POST(
      buildRequest("/api/v1/properties", { method: "POST", body: validPropertyBody }),
    );
    expect(res.status).toBe(401);
  });

  it("403 for a caretaker without create_property (C0)", async () => {
    const caretaker = makeUser({
      _id: CARETAKER_ID,
      role: "caretaker",
      privileges: [],
    });
    user.findById.mockReturnValue(buildQuery(caretaker));
    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        body: validPropertyBody,
        token: signToken(CARETAKER_ID),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("403 for caretaker profiles C2/C3/C4", async () => {
    const privilegeProfiles = [
      ["edit_property"],
      ["delete_assigned_property"],
      ["manage_tenants"],
    ] as const;
    for (const privileges of privilegeProfiles) {
      const caretaker = makeUser({
        _id: CARETAKER_ID,
        role: "caretaker",
        privileges: [...privileges],
      });
      user.findById.mockReturnValue(buildQuery(caretaker));
      const res = await POST(
        buildRequest("/api/v1/properties", {
          method: "POST",
          body: validPropertyBody,
          token: signToken(CARETAKER_ID),
        }),
      );
      expect(res.status, `expected 403 for privileges ${privileges.join(",")}`).toBe(403);
    }
  });

  it("403 for an orphaned caretaker", async () => {
    const caretaker = makeUser({
      _id: CARETAKER_ID,
      role: "caretaker",
      privileges: ["create_property"],
    });
    user.findById.mockReturnValue(buildQuery(caretaker));
    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        body: validPropertyBody,
        token: signToken(CARETAKER_ID),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("403 for a tenant actor", async () => {
    const tenant = makeUser({ _id: makeObjectId("tenant"), role: "tenant" });
    user.findById.mockReturnValue(buildQuery(tenant));
    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        body: validPropertyBody,
        token: signToken(tenant._id),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("owner create attributes ownerId and createdById to the actor", async () => {
    const owner = makeUser({ _id: OWNER_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(owner));
    property.create.mockResolvedValue(validCreatedProperty);

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        body: validPropertyBody,
        token: signToken(OWNER_ID),
      }),
    );
    expect(res.status).toBe(201);
    expect(property.create).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: OWNER_ID,
        createdById: OWNER_ID,
        published: false,
      }),
    );
    const body = await json(res);
    expect((body.data as { title?: string }).title).toBe("Sunset Villa");
  });

  it("owner create ignores a spoofed ownerId in the body", async () => {
    const owner = makeUser({ _id: OWNER_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(owner));
    property.create.mockResolvedValue(validCreatedProperty);

    const spoofed = makeObjectId("spoof");
    const caretakerLookup = makeUser({
      _id: CARETAKER_ID,
      role: "caretaker",
    });
    user.find.mockReturnValue(buildQuery([caretakerLookup]));

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {
          ...validPropertyBody,
          ownerId: spoofed,
          published: true,
        },
      }),
    );
    expect(res.status).toBe(201);
    expect(property.create).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: OWNER_ID, createdById: OWNER_ID }),
    );
    const createArgs = property.create.mock.calls[0][0] as { ownerId: string; published: boolean };
    expect(createArgs.ownerId).not.toBe(spoofed);
    expect(createArgs.published).toBe(false);
  });

  it("owner create validates caretakerIds reference caretaker users", async () => {
    const owner = makeUser({ _id: OWNER_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(owner));
    // Requested two caretakers but only one exists as a caretaker user.
    user.find.mockReturnValue(buildQuery([makeUser({ _id: CARETAKER_ID, role: "caretaker" })]));

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { ...validPropertyBody, caretakerIds: [CARETAKER_ID, makeObjectId("ghost")] },
      }),
    );
    expect(res.status).toBe(400);
    expect(property.create).not.toHaveBeenCalled();
  });

  it("caretaker C1 create attributes ownerId to the managing owner and self-appends to caretakerIds", async () => {
    const caretaker = makeUser({
      _id: CARETAKER_ID,
      role: "caretaker",
      privileges: ["create_property"],
    });
    user.findById.mockReturnValue(buildQuery(caretaker));
    mockStaffPortfolio({
      userId: CARETAKER_ID,
      role: "caretaker",
      ownerId: OTHER_OWNER_ID,
      propertyIds: [PROPERTY_ID],
    });
    user.findOne.mockReturnValue(
      buildQuery({ _id: OTHER_OWNER_ID, role: "admin", isActive: true }),
    );
    // the creator is auto-appended to caretakerIds, so the caretaker-id
    // validation lookup sees the actor's own doc
    user.find.mockReturnValue(buildQuery([{ _id: CARETAKER_ID, role: "caretaker" }]));
    property.create.mockResolvedValue(
      makeProperty({
        _id: makeObjectId("p1"),
        ownerId: OTHER_OWNER_ID,
      }),
    );

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(CARETAKER_ID),
        body: validPropertyBody,
      }),
    );
    expect(res.status).toBe(201);
    expect(user.findOne).toHaveBeenCalledWith({
      _id: OTHER_OWNER_ID,
      role: "admin",
      isActive: true,
    });
    expect(property.create).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: OTHER_OWNER_ID,
        createdById: CARETAKER_ID,
      }),
    );
  });

  it("caretaker C1 create fails closed when the managing owner is missing", async () => {
    const caretaker = makeUser({
      _id: CARETAKER_ID,
      role: "caretaker",
      privileges: ["create_property"],
    });
    user.findById.mockReturnValue(buildQuery(caretaker));
    mockStaffPortfolio({
      userId: CARETAKER_ID,
      role: "caretaker",
      ownerId: OTHER_OWNER_ID,
      propertyIds: [PROPERTY_ID],
    });
    user.findOne.mockReturnValue(buildQuery(null));

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(CARETAKER_ID),
        body: validPropertyBody,
      }),
    );
    expect(res.status).toBe(403);
  });

  it("system-admin create requires an active owner target", async () => {
    const admin = makeUser({ _id: makeObjectId("admin"), role: "system-admin" });
    user.findById.mockReturnValue(buildQuery(admin));

    const missing = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(admin._id),
        body: validPropertyBody,
      }),
    );
    expect(missing.status).toBe(400);

    user.findOne.mockReturnValue(buildQuery({ _id: OWNER_ID, role: "admin", isActive: true }));
    property.create.mockResolvedValue(validCreatedProperty);

    const ok = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(admin._id),
        body: { ...validPropertyBody, targetOwnerId: OWNER_ID },
      }),
    );
    expect(ok.status).toBe(201);
    expect(property.create).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: OWNER_ID, createdById: admin._id }),
    );
  });

  it("returns 400 for an invalid payload", async () => {
    const owner = makeUser({ _id: OWNER_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(owner));
    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { title: "   ", price: -5 },
      }),
    );
    expect(res.status).toBe(400);
    expect(property.create).not.toHaveBeenCalled();
  });

  it("generates units from the block/floor structure", async () => {
    const owner = makeUser({ _id: OWNER_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(owner));
    property.create.mockResolvedValue({
      ...validCreatedProperty,
      blocks: [
        {
          _id: "block-1",
          name: "Block A",
          order: 0,
          rentOverride: null,
          floors: [
            { _id: "floor-g", level: 0, label: "", unitsPerFloor: 2, rentOverride: null },
            { _id: "floor-3", level: 3, label: "", unitsPerFloor: 1, rentOverride: null },
          ],
        },
      ],
    });
    unit.insertMany.mockResolvedValue([]);

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {
          ...validPropertyBody,
          blocks: [
            {
              name: "Block A",
              floors: [
                { level: 0, unitsPerFloor: 2 },
                { level: 3, unitsPerFloor: 1 },
              ],
            },
          ],
        },
      }),
    );

    expect(res.status).toBe(201);
    expect(unit.insertMany).toHaveBeenCalledTimes(1);
    const inserted = unit.insertMany.mock.calls[0][0] as Array<{
      name: string;
      propertyId: string;
    }>;
    expect(inserted.map((u) => u.name)).toEqual(["GA", "GB", "3A"]);
    expect(inserted.every((u) => u.propertyId === validCreatedProperty._id)).toBe(true);
    const body = await json(res);
    expect(body.unitsCreated).toBe(3);
  });

  it("rejects a structure exceeding the unit cap", async () => {
    const owner = makeUser({ _id: OWNER_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(owner));

    const floors = Array.from({ length: 11 }, (_, i) => ({ level: i, unitsPerFloor: 200 }));
    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { ...validPropertyBody, blocks: [{ name: "Mega", floors }] },
      }),
    );
    expect(res.status).toBe(400);
    expect(property.create).not.toHaveBeenCalled();
    expect(unit.insertMany).not.toHaveBeenCalled();
  });

  it("rolls the property back when unit generation fails", async () => {
    const owner = makeUser({ _id: OWNER_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(owner));
    property.create.mockResolvedValue({
      ...validCreatedProperty,
      blocks: [
        {
          _id: "block-1",
          name: "Block A",
          order: 0,
          rentOverride: null,
          floors: [{ _id: "floor-g", level: 0, label: "", unitsPerFloor: 1, rentOverride: null }],
        },
      ],
    });
    unit.insertMany.mockRejectedValue(new Error("duplicate key"));
    property.deleteOne.mockResolvedValue({ deletedCount: 1 });

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {
          ...validPropertyBody,
          blocks: [{ name: "Block A", floors: [{ level: 0, unitsPerFloor: 1 }] }],
        },
      }),
    );
    expect(res.status).toBe(400);
    expect(property.deleteOne).toHaveBeenCalledWith({ _id: validCreatedProperty._id });
  });

  it("persists purpose and dateCompleted with block/floor purpose overrides", async () => {
    const owner = makeUser({ _id: OWNER_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(owner));
    property.create.mockResolvedValue({
      ...validCreatedProperty,
      purpose: "commercial",
      dateCompleted: new Date("2024-05-01"),
      blocks: [
        {
          _id: "block-1",
          name: "Plaza",
          order: 0,
          purpose: "commercial",
          floors: [{ _id: "floor-1", level: 1, label: "", unitsPerFloor: 1, purpose: "storage" }],
        },
      ],
    });
    unit.insertMany.mockResolvedValue([]);

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {
          ...validPropertyBody,
          purpose: "commercial",
          dateCompleted: "2024-05-01",
          blocks: [
            {
              name: "Plaza",
              purpose: "commercial",
              floors: [{ level: 1, unitsPerFloor: 1, purpose: "storage" }],
            },
          ],
        },
      }),
    );

    expect(res.status).toBe(201);
    expect(property.create).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: "commercial",
        dateCompleted: expect.any(Date),
      }),
    );
  });

  it("admin create auto-assigns management assignment and dual-writes blocks", async () => {
    const ADMIN_ID = makeObjectId("admin-creator");
    const adminUser = makeUser({ _id: ADMIN_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(adminUser));
    managementAssignment.find.mockReturnValue(buildQuery([]));
    const createdPropId = makeObjectId("created-prop");
    property.create.mockResolvedValue({
      ...validCreatedProperty,
      _id: createdPropId,
      ownerId: ADMIN_ID,
      createdById: ADMIN_ID,
      blocks: [
        {
          _id: "block-alpha",
          name: "Alpha Block",
          order: 0,
          rentOverride: null,
          purpose: null,
          floors: [{ _id: "floor-0", level: 0, unitsPerFloor: 1 }],
        },
      ],
    });
    unit.insertMany.mockResolvedValue([]);
    block.insertMany.mockResolvedValue([]);
    managementAssignment.create.mockResolvedValue({});

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(ADMIN_ID, { role: "admin" }),
        body: {
          ...validPropertyBody,
          blocks: [
            {
              name: "Alpha Block",
              floors: [{ level: 0, unitsPerFloor: 1 }],
            },
          ],
        },
      }),
    );

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.duplicateCandidates).toEqual([]);
    expect(property.create).toHaveBeenCalledWith(
      expect.objectContaining({
        identityHash: expect.any(String),
      }),
    );
    expect(block.insertMany).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          propertyId: String(createdPropId),
          name: "Alpha Block",
          legacyEmbeddedId: "block-alpha",
        }),
      ],
      { ordered: false },
    );
    expect(managementAssignment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        principalUserId: ADMIN_ID,
        accessRole: "admin",
        scopeType: "property",
        propertyId: String(createdPropId),
        status: "active",
      }),
    );
  });

  it("admin create auto-assigns management assignment and dual-writes blocks", async () => {
    const ADMIN_ID = makeObjectId("admin-creator");
    const adminUser = makeUser({ _id: ADMIN_ID, role: "admin" });
    user.findById.mockReturnValue(buildQuery(adminUser));
    managementAssignment.find.mockReturnValue(buildQuery([]));
    const createdPropId = makeObjectId("created-prop");
    property.create.mockResolvedValue({
      ...validCreatedProperty,
      _id: createdPropId,
      ownerId: ADMIN_ID,
      createdById: ADMIN_ID,
      blocks: [
        {
          _id: "block-alpha",
          name: "Alpha Block",
          order: 0,
          rentOverride: null,
          purpose: null,
          floors: [{ _id: "floor-0", level: 0, unitsPerFloor: 1 }],
        },
      ],
    });
    unit.insertMany.mockResolvedValue([]);
    block.insertMany.mockResolvedValue([]);
    managementAssignment.create.mockResolvedValue({});

    const res = await POST(
      buildRequest("/api/v1/properties", {
        method: "POST",
        token: signToken(ADMIN_ID, { role: "admin" }),
        body: {
          ...validPropertyBody,
          blocks: [
            {
              name: "Alpha Block",
              floors: [{ level: 0, unitsPerFloor: 1 }],
            },
          ],
        },
      }),
    );

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.duplicateCandidates).toEqual([]);
    expect(property.create).toHaveBeenCalledWith(
      expect.objectContaining({
        identityHash: expect.any(String),
      }),
    );
    expect(block.insertMany).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          propertyId: String(createdPropId),
          name: "Alpha Block",
          legacyEmbeddedId: "block-alpha",
        }),
      ],
      { ordered: false },
    );
    expect(managementAssignment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        principalUserId: ADMIN_ID,
        accessRole: "admin",
        scopeType: "property",
        propertyId: String(createdPropId),
        status: "active",
      }),
    );
  });
});
