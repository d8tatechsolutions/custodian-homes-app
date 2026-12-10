/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import {
  buildQuery,
  getModelStubs,
  mockStaffPortfolio,
  resetModelStubs,
} from "@/test/utils/model-mocks";

// These route tests stub the database per test. authenticateSession also checks the
// account is active and the token is not revoked (covered in auth-scope.test.ts);
// here it reads the token only, as the routes did before that check existed.
vi.mock("@/lib/auth-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth-scope")>();
  const { authenticate } = await import("@/lib/permissions");
  return { ...actual, authenticateSession: async (request: Request) => authenticate(request) };
});

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/MoveRequest", () => ({ MoveRequest: getModelStubs().moverrequest }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/lib/notifications", () => ({
  notifyMoveRequestCreated: vi.fn().mockResolvedValue(true),
}));

import { GET, POST } from "@/app/api/v1/move-requests/route";
import { notifyMoveRequestCreated } from "@/lib/notifications";

const { user, property, tenant, unit, moverrequest, managementAssignment } = getModelStubs();

const OWNER_ID = makeObjectId("admin");
const CUSTODIAN_ID = makeObjectId("custodian");
const CARETAKER_ID = makeObjectId("caretaker");
const TENANT_ID = makeObjectId("tenant");
const PROP_ID = makeObjectId("prop");
const TENANT_DOC_ID = makeObjectId("tenantdoc");

function listResult(docs: unknown[]) {
  moverrequest.find.mockReturnValue(buildQuery(docs));
  moverrequest.countDocuments.mockResolvedValue(docs.length);
}

describe("GET /api/v1/move-requests", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("401 when unauthenticated", async () => {
    const res = await GET(buildRequest("/api/v1/move-requests"));
    expect(res.status).toBe(401);
  });

  it("scopes an owner to requests against their portfolio", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["move-request:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([]);
    const res = await GET(buildRequest("/api/v1/move-requests", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    expect(moverrequest.find).toHaveBeenCalledWith({
      $or: [{ propertyId: { $in: [PROP_ID] } }],
    });
  });

  it("scopes a tenant to their own requests", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    listResult([]);
    const res = await GET(buildRequest("/api/v1/move-requests", { token: signToken(TENANT_ID) }));
    expect(res.status).toBe(200);
    expect(moverrequest.find).toHaveBeenCalledWith({ requestedById: TENANT_ID });
  });

  it("scopes a custodian to their managing owner", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: CUSTODIAN_ID, role: "custodian" })));
    mockStaffPortfolio({
      userId: CUSTODIAN_ID,
      role: "custodian",
      ownerId: OWNER_ID,
      propertyIds: [PROP_ID],
    });
    listResult([]);
    const res = await GET(
      buildRequest("/api/v1/move-requests", { token: signToken(CUSTODIAN_ID) }),
    );
    expect(res.status).toBe(200);
    expect(moverrequest.find).toHaveBeenCalledWith({ ownerId: OWNER_ID });
  });

  it("scopes a caretaker to assigned properties of the managing owner", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: CARETAKER_ID, role: "caretaker" })));
    mockStaffPortfolio({
      userId: CARETAKER_ID,
      role: "caretaker",
      ownerId: OWNER_ID,
      propertyIds: [PROP_ID],
    });
    listResult([]);

    const res = await GET(
      buildRequest("/api/v1/move-requests", { token: signToken(CARETAKER_ID) }),
    );
    expect(res.status).toBe(200);
    expect(moverrequest.find).toHaveBeenCalledWith({
      ownerId: { $in: [OWNER_ID] },
      propertyId: { $in: [PROP_ID] },
    });
  });

  it("scopes an admin to move-requests on assigned properties or units", async () => {
    const ADMIN_ID = makeObjectId("admin");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: ADMIN_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: makeObjectId("admin"),
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["move-request:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([]);

    const res = await GET(buildRequest("/api/v1/move-requests", { token: signToken(ADMIN_ID) }));
    expect(res.status).toBe(200);
    expect(moverrequest.find).toHaveBeenCalledWith({
      $or: [{ propertyId: { $in: [PROP_ID] } }],
    });
  });

  it("enriches results with property titles and requester names", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["move-request:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    const mr = {
      _id: makeObjectId("mr"),
      type: "move-in",
      propertyId: PROP_ID,
      ownerId: OWNER_ID,
      requestedById: TENANT_ID,
      requestedByRole: "tenant",
      status: "pending",
    };
    listResult([mr]);
    property.find.mockReturnValue(buildQuery([{ _id: PROP_ID, title: "Sunset Villa" }]));
    user.find.mockReturnValue(buildQuery([{ _id: TENANT_ID, name: "Amina" }]));

    const res = await GET(buildRequest("/api/v1/move-requests", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data[0]).toMatchObject({
      propertyTitle: "Sunset Villa",
      requestedByName: "Amina",
    });
  });

  it("enriches results with the requested unit name and block", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["move-request:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    const unitId = makeObjectId("unit");
    listResult([
      {
        _id: makeObjectId("mr"),
        type: "move-in",
        propertyId: PROP_ID,
        ownerId: OWNER_ID,
        unitId,
        requestedById: TENANT_ID,
        requestedByRole: "tenant",
        status: "pending",
      },
    ]);
    property.find.mockReturnValue(buildQuery([]));
    user.find.mockReturnValue(buildQuery([]));
    unit.find.mockReturnValue(buildQuery([{ _id: unitId, name: "3A", blockName: "D" }]));

    const res = await GET(buildRequest("/api/v1/move-requests", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data[0]).toMatchObject({ unitName: "3A", blockName: "D" });
  });
});

describe("POST /api/v1/move-requests", () => {
  const notifyMoveRequestCreatedMock = vi.mocked(notifyMoveRequestCreated);

  beforeEach(() => {
    resetModelStubs();
    notifyMoveRequestCreatedMock.mockReset().mockResolvedValue(true);
  });

  it("401 when unauthenticated", async () => {
    const res = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        body: { type: "move-out", propertyId: PROP_ID },
      }),
    );
    expect(res.status).toBe(401);
  });

  it("400 for an invalid payload", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    const res = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { type: "move-sideways", propertyId: PROP_ID },
      }),
    );
    expect(res.status).toBe(400);
  });

  it("403 when a tenant has no tenancy on the property", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(buildQuery({ _id: PROP_ID, ownerId: OWNER_ID }));
    tenant.findOne.mockReturnValue(buildQuery(null));

    const res = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: { type: "move-out", propertyId: PROP_ID },
      }),
    );
    expect(res.status).toBe(403);
    expect(moverrequest.create).not.toHaveBeenCalled();
  });

  it("lets an occupying tenant file a move-out request", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(buildQuery({ _id: PROP_ID, ownerId: OWNER_ID }));
    tenant.findOne.mockReturnValue(buildQuery({ _id: TENANT_DOC_ID }));
    moverrequest.create.mockResolvedValue({ _id: makeObjectId("mr") });

    const res = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: {
          type: "move-out",
          propertyId: PROP_ID,
          unitId: makeObjectId("unit"),
          requestedDate: new Date(Date.now() + 40 * 86_400_000).toISOString(),
        },
      }),
    );
    expect(res.status).toBe(201);
    expect(moverrequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: OWNER_ID,
        requestedById: TENANT_ID,
        requestedByRole: "tenant",
        tenantId: TENANT_DOC_ID,
        status: "pending",
      }),
    );
    expect(notifyMoveRequestCreatedMock).toHaveBeenCalledTimes(1);
  });

  it("a tenant's move-out needs a date with the property's notice (DEP-4)", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(
      buildQuery({ _id: PROP_ID, ownerId: OWNER_ID, billing: { noticeDays: 60 } }),
    );
    tenant.findOne.mockReturnValue(buildQuery({ _id: TENANT_DOC_ID }));

    const noDate = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: { type: "move-out", propertyId: PROP_ID },
      }),
    );
    expect(noDate.status).toBe(400);

    const tooSoon = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: {
          type: "move-out",
          propertyId: PROP_ID,
          requestedDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        },
      }),
    );
    expect(tooSoon.status).toBe(400);
    expect(((await tooSoon.json()) as { noticeDays?: number }).noticeDays).toBe(60);
    expect(moverrequest.create).not.toHaveBeenCalled();
  });

  it("lets a tenant file by email match and heals the tenancy link", async () => {
    user.findById.mockReturnValue(
      buildQuery(makeUser({ _id: TENANT_ID, role: "tenant", email: "amina@home.co" })),
    );
    property.findById.mockReturnValue(buildQuery({ _id: PROP_ID, ownerId: OWNER_ID }));
    // First lookup (by userId) misses, second (by email) hits.
    tenant.findOne
      .mockReturnValueOnce(buildQuery(null))
      .mockReturnValueOnce(buildQuery({ _id: TENANT_DOC_ID }));
    moverrequest.create.mockResolvedValue({ _id: makeObjectId("mr") });
    tenant.find.mockReturnValue(buildQuery([{ _id: TENANT_DOC_ID, userId: "" }]));
    tenant.updateMany.mockResolvedValue({ modifiedCount: 1 });

    const res = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: {
          type: "move-out",
          propertyId: PROP_ID,
          unitId: makeObjectId("unit"),
          requestedDate: new Date(Date.now() + 40 * 86_400_000).toISOString(),
        },
      }),
    );
    expect(res.status).toBe(201);
    expect(tenant.findOne).toHaveBeenNthCalledWith(2, {
      email: "amina@home.co",
      propertyId: PROP_ID,
    });
    expect(tenant.updateMany).toHaveBeenCalledWith(
      { _id: { $in: [TENANT_DOC_ID] } },
      { $set: { userId: TENANT_ID, noAccount: false } },
    );
    expect(moverrequest.create).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: TENANT_DOC_ID, ownerId: OWNER_ID }),
    );
    expect(notifyMoveRequestCreatedMock).toHaveBeenCalledTimes(1);
  });

  it("lets an owner file against their own property", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["move-request:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    property.findById.mockReturnValue(buildQuery({ _id: PROP_ID, ownerId: OWNER_ID }));
    moverrequest.create.mockResolvedValue({ _id: makeObjectId("mr") });

    const res = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { type: "move-in", propertyId: PROP_ID },
      }),
    );
    expect(res.status).toBe(201);
    expect(moverrequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: OWNER_ID,
        requestedById: OWNER_ID,
        requestedByRole: "admin",
      }),
    );
    expect(notifyMoveRequestCreatedMock).toHaveBeenCalledTimes(1);
  });

  it("403 when an owner files against a foreign property", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    property.findById.mockReturnValue(buildQuery({ _id: PROP_ID, ownerId: makeObjectId("other") }));

    const res = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { type: "move-in", propertyId: PROP_ID },
      }),
    );
    expect(res.status).toBe(403);
    expect(notifyMoveRequestCreatedMock).not.toHaveBeenCalled();
  });

  it("lets a custodian file against their managing owner's property", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: CUSTODIAN_ID, role: "custodian" })));
    mockStaffPortfolio({
      userId: CUSTODIAN_ID,
      role: "custodian",
      ownerId: OWNER_ID,
      propertyIds: [PROP_ID],
    });
    property.findById.mockReturnValue(buildQuery({ _id: PROP_ID, ownerId: OWNER_ID }));
    moverrequest.create.mockResolvedValue({ _id: makeObjectId("mr") });

    const res = await POST(
      buildRequest("/api/v1/move-requests", {
        method: "POST",
        token: signToken(CUSTODIAN_ID),
        body: { type: "move-out", propertyId: PROP_ID },
      }),
    );
    expect(res.status).toBe(201);
    expect(notifyMoveRequestCreatedMock).toHaveBeenCalledTimes(1);
  });
});
