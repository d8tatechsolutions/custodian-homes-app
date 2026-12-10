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
vi.mock("@/models/Application", () => ({ Application: getModelStubs().application }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/lib/attributions", () => ({
  bindApplicationAttribution: vi.fn().mockResolvedValue(null),
}));

import { GET, POST } from "@/app/api/v1/applications/route";

const { user, property, application, unit, managementAssignment } = getModelStubs();

const OWNER_ID = makeObjectId("admin");
const CUSTODIAN_ID = makeObjectId("custodian");
const CARETAKER_ID = makeObjectId("caretaker");
const TENANT_ID = makeObjectId("tenant");
const PROP_ID = makeObjectId("prop");

function listResult(docs: unknown[]) {
  application.find.mockReturnValue(buildQuery(docs));
  application.countDocuments.mockResolvedValue(docs.length);
}

function availablePropertyDoc() {
  return { _id: PROP_ID, ownerId: OWNER_ID, published: true, status: "available" };
}

describe("GET /api/v1/applications", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("401 when unauthenticated", async () => {
    const res = await GET(buildRequest("/api/v1/applications"));
    expect(res.status).toBe(401);
  });

  it("scopes an owner to applications against their portfolio", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["application:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([]);
    const res = await GET(buildRequest("/api/v1/applications", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    expect(application.find).toHaveBeenCalledWith({
      $or: [{ propertyId: { $in: [PROP_ID] } }],
    });
  });

  it("scopes a tenant to their own applications", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    listResult([]);
    const res = await GET(buildRequest("/api/v1/applications", { token: signToken(TENANT_ID) }));
    expect(res.status).toBe(200);
    expect(application.find).toHaveBeenCalledWith({ applicantUserId: TENANT_ID });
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
    const res = await GET(buildRequest("/api/v1/applications", { token: signToken(CUSTODIAN_ID) }));
    expect(res.status).toBe(200);
    expect(application.find).toHaveBeenCalledWith({ ownerId: OWNER_ID });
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

    const res = await GET(buildRequest("/api/v1/applications", { token: signToken(CARETAKER_ID) }));
    expect(res.status).toBe(200);
    expect(application.find).toHaveBeenCalledWith({
      ownerId: { $in: [OWNER_ID] },
      propertyId: { $in: [PROP_ID] },
    });
  });

  it("scopes an admin to applications on assigned properties or units", async () => {
    const ADMIN_ID = makeObjectId("admin");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: ADMIN_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: makeObjectId("admin"),
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["application:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([]);

    const res = await GET(buildRequest("/api/v1/applications", { token: signToken(ADMIN_ID) }));
    expect(res.status).toBe(200);
    expect(application.find).toHaveBeenCalledWith({
      $or: [{ propertyId: { $in: [PROP_ID] } }],
    });
  });

  it("enriches results with property titles", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["application:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([
      {
        _id: makeObjectId("app"),
        propertyId: PROP_ID,
        ownerId: OWNER_ID,
        applicantUserId: TENANT_ID,
        applicantName: "Amina",
        applicantEmail: "amina@home.co",
        status: "pending",
      },
    ]);
    property.find.mockReturnValue(buildQuery([{ _id: PROP_ID, title: "Sunset Villa" }]));

    const res = await GET(buildRequest("/api/v1/applications", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data[0]).toMatchObject({ propertyTitle: "Sunset Villa" });
  });

  it("enriches results with the requested unit name", async () => {
    const UNIT_ID = makeObjectId("unit");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["application:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([
      {
        _id: makeObjectId("app"),
        propertyId: PROP_ID,
        unitId: UNIT_ID,
        ownerId: OWNER_ID,
        applicantUserId: TENANT_ID,
        applicantName: "Amina",
        applicantEmail: "amina@home.co",
        status: "pending",
      },
    ]);
    property.find.mockReturnValue(buildQuery([{ _id: PROP_ID, title: "Sunset Villa" }]));
    unit.find.mockReturnValue(buildQuery([{ _id: UNIT_ID, name: "3A" }]));

    const res = await GET(buildRequest("/api/v1/applications", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({ _id: { $in: [UNIT_ID] } });
    const json = await res.json();
    expect(json.data[0]).toMatchObject({ propertyTitle: "Sunset Villa", unitName: "3A" });
  });
});

describe("POST /api/v1/applications", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("401 when unauthenticated", async () => {
    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        body: { propertyId: PROP_ID, name: "Amina", email: "amina@home.co" },
      }),
    );
    expect(res.status).toBe(401);
  });

  it("400 for an invalid payload", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: { propertyId: PROP_ID, email: "not-an-email" },
      }),
    );
    expect(res.status).toBe(400);
  });

  it("403 when a non-tenant applies", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { propertyId: PROP_ID, name: "Amina", email: "amina@home.co" },
      }),
    );
    expect(res.status).toBe(403);
    expect(application.create).not.toHaveBeenCalled();
  });

  it("404 when the property does not exist", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(buildQuery(null));
    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: { propertyId: PROP_ID, name: "Amina", email: "amina@home.co" },
      }),
    );
    expect(res.status).toBe(404);
  });

  it("409 when a pending application already exists", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(buildQuery(availablePropertyDoc()));
    application.findOne.mockReturnValue(buildQuery({ _id: makeObjectId("app") }));

    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: { propertyId: PROP_ID, name: "Amina", email: "amina@home.co" },
      }),
    );
    expect(res.status).toBe(409);
    expect(application.create).not.toHaveBeenCalled();
  });

  it("201 creates an application for a tenant with the resolved owner", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(buildQuery(availablePropertyDoc()));
    application.findOne.mockReturnValue(buildQuery(null));
    application.create.mockResolvedValue({ _id: makeObjectId("app") });

    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: {
          propertyId: PROP_ID,
          name: "Amina",
          email: "AMINA@home.co",
          message: "Interested",
        },
      }),
    );
    expect(res.status).toBe(201);
    expect(application.create).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: PROP_ID,
        ownerId: OWNER_ID,
        applicantUserId: TENANT_ID,
        applicantName: "Amina",
        applicantEmail: "amina@home.co",
        status: "pending",
      }),
    );
  });

  it("409 when the property is not accepting applications", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(
      buildQuery({ _id: PROP_ID, ownerId: OWNER_ID, published: false, status: "available" }),
    );

    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: { propertyId: PROP_ID, name: "Amina", email: "amina@home.co" },
      }),
    );
    expect(res.status).toBe(409);
    expect(application.create).not.toHaveBeenCalled();
  });

  it("201 stores the requested unitId", async () => {
    const UNIT_ID = makeObjectId("unit");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(buildQuery(availablePropertyDoc()));
    application.findOne.mockReturnValue(buildQuery(null));
    unit.findById.mockReturnValue(
      buildQuery({ _id: UNIT_ID, propertyId: PROP_ID, status: "available" }),
    );
    application.create.mockResolvedValue({ _id: makeObjectId("app"), unitId: UNIT_ID });

    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: {
          propertyId: PROP_ID,
          unitId: UNIT_ID,
          name: "Amina",
          email: "amina@home.co",
        },
      }),
    );
    expect(res.status).toBe(201);
    expect(unit.findById).toHaveBeenCalledWith(UNIT_ID);
    expect(application.create).toHaveBeenCalledWith(
      expect.objectContaining({ propertyId: PROP_ID, unitId: UNIT_ID }),
    );
  });

  it("404 when the requested unit does not exist", async () => {
    const UNIT_ID = makeObjectId("unit");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(buildQuery(availablePropertyDoc()));
    application.findOne.mockReturnValue(buildQuery(null));
    unit.findById.mockReturnValue(buildQuery(null));

    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: { propertyId: PROP_ID, unitId: UNIT_ID, name: "Amina", email: "amina@home.co" },
      }),
    );
    expect(res.status).toBe(404);
    expect(application.create).not.toHaveBeenCalled();
  });

  it("400 when the unit belongs to another property", async () => {
    const UNIT_ID = makeObjectId("unit");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(buildQuery(availablePropertyDoc()));
    application.findOne.mockReturnValue(buildQuery(null));
    unit.findById.mockReturnValue(
      buildQuery({ _id: UNIT_ID, propertyId: makeObjectId("other"), status: "available" }),
    );

    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: { propertyId: PROP_ID, unitId: UNIT_ID, name: "Amina", email: "amina@home.co" },
      }),
    );
    expect(res.status).toBe(400);
    expect(application.create).not.toHaveBeenCalled();
  });

  it("409 when the requested unit is no longer available", async () => {
    const UNIT_ID = makeObjectId("unit");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    property.findById.mockReturnValue(buildQuery(availablePropertyDoc()));
    application.findOne.mockReturnValue(buildQuery(null));
    unit.findById.mockReturnValue(
      buildQuery({ _id: UNIT_ID, propertyId: PROP_ID, status: "occupied" }),
    );

    const res = await POST(
      buildRequest("/api/v1/applications", {
        method: "POST",
        token: signToken(TENANT_ID),
        body: { propertyId: PROP_ID, unitId: UNIT_ID, name: "Amina", email: "amina@home.co" },
      }),
    );
    expect(res.status).toBe(409);
    expect(application.create).not.toHaveBeenCalled();
  });
});
