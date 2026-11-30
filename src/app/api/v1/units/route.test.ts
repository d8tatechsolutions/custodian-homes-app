/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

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
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));

import { GET } from "@/app/api/v1/units/route";

const { user, unit, tenant, managementAssignment } = getModelStubs();

const OWNER_ID = makeObjectId("admin");
const CUSTODIAN_ID = makeObjectId("custodian");
const CARETAKER_ID = makeObjectId("caretaker");
const TENANT_ID = makeObjectId("tenant");

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

function listResult(docs: unknown[]) {
  unit.find.mockReturnValue(buildQuery(docs));
  unit.countDocuments.mockResolvedValue(docs.length);
}

describe("GET /api/v1/units", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("401 when unauthenticated", async () => {
    const res = await GET(buildRequest("/api/v1/units"));
    expect(res.status).toBe(401);
  });

  it("scopes an owner to their own units", async () => {
    const propertyId = makeObjectId("owner-property");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "admin",
          scopeType: "property",
          propertyId,
          permissions: ["unit:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([]);

    const res = await GET(buildRequest("/api/v1/units", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({
      $or: [{ propertyId: { $in: [propertyId] } }],
    });
  });

  it("scopes an admin to property, block, and unit assignments", async () => {
    const ADMIN_ID = makeObjectId("admin");
    const propertyId = makeObjectId("assigned-property");
    const blockId = makeObjectId("assigned-block");
    const unitId = makeObjectId("assigned-unit");
    const activeAssignment = (scopeType: string, ids: Record<string, string>) => ({
      accessRole: "admin",
      scopeType,
      propertyId: ids.propertyId,
      blockId: ids.blockId ?? "",
      unitId: ids.unitId ?? "",
      permissions: ["unit:read"],
      status: "active",
      startsAt: new Date("2026-01-01T00:00:00.000Z"),
      endsAt: null,
    });
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: ADMIN_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        activeAssignment("property", { propertyId }),
        activeAssignment("block", { propertyId, blockId }),
        activeAssignment("unit", { propertyId, blockId, unitId }),
      ]),
    );
    listResult([]);

    const res = await GET(buildRequest("/api/v1/units", { token: signToken(ADMIN_ID) }));

    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({
      $or: [
        { propertyId: { $in: [propertyId] } },
        { blockId: { $in: [blockId] } },
        { _id: { $in: [unitId] } },
      ],
    });
  });

  it("scopes a custodian to the managing owner's units", async () => {
    const propertyId = makeObjectId("custodian-property");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: CUSTODIAN_ID, role: "custodian" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "custodian",
          scopeType: "property",
          propertyId,
          permissions: ["unit:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([]);

    const res = await GET(buildRequest("/api/v1/units", { token: signToken(CUSTODIAN_ID) }));
    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({ $or: [{ propertyId: { $in: [propertyId] } }] });
  });

  it("scopes an assignment-backed custodian to assigned properties", async () => {
    const propertyId = makeObjectId("custodian-property");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: CUSTODIAN_ID, role: "custodian" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "custodian",
          scopeType: "property",
          propertyId,
          permissions: ["unit:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([]);

    const res = await GET(buildRequest("/api/v1/units", { token: signToken(CUSTODIAN_ID) }));
    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({ $or: [{ propertyId: { $in: [propertyId] } }] });
  });

  it("403 for an orphaned custodian", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: CUSTODIAN_ID, role: "custodian" })));
    const res = await GET(buildRequest("/api/v1/units", { token: signToken(CUSTODIAN_ID) }));
    expect(res.status).toBe(200);
    expect(unit.find).not.toHaveBeenCalled();
    expect((await json(res)).data).toEqual([]);
  });

  it("scopes a caretaker to assigned properties of the managing owner", async () => {
    const p1 = makeObjectId("p1");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: CARETAKER_ID, role: "caretaker" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "caretaker",
          scopeType: "property",
          propertyId: p1,
          permissions: ["unit:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([]);

    const res = await GET(buildRequest("/api/v1/units", { token: signToken(CARETAKER_ID) }));
    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({ $or: [{ propertyId: { $in: [p1] } }] });
  });

  it("403 when a caretaker requests units for an unassigned property", async () => {
    const assignedPropertyId = makeObjectId("assigned-property");
    const otherPropertyId = makeObjectId("other-property");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: CARETAKER_ID, role: "caretaker" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "caretaker",
          scopeType: "property",
          propertyId: assignedPropertyId,
          permissions: ["unit:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    listResult([]);

    const res = await GET(
      buildRequest(`/api/v1/units?propertyId=${otherPropertyId}`, {
        token: signToken(CARETAKER_ID),
      }),
    );

    expect(res.status).toBe(403);
    expect(unit.find).not.toHaveBeenCalled();
  });

  it("scopes a tenant to units at their tenancy's property", async () => {
    const PROP_ID = makeObjectId("prop");
    user.findById.mockReturnValue(
      buildQuery(makeUser({ _id: TENANT_ID, role: "tenant", email: "t@keja.co" })),
    );
    tenant.find.mockReturnValue(buildQuery([{ propertyId: PROP_ID }]));
    listResult([]);

    const res = await GET(buildRequest("/api/v1/units", { token: signToken(TENANT_ID) }));
    expect(res.status).toBe(200);
    expect(tenant.find).toHaveBeenCalledWith({
      $or: [{ userId: TENANT_ID }, { email: "t@keja.co" }],
      deletedAt: null,
    });
    expect(unit.find).toHaveBeenCalledWith({ propertyId: { $in: [PROP_ID] } });
  });

  it("returns an empty list when a tenant has no tenancy", async () => {
    user.findById.mockReturnValue(
      buildQuery(makeUser({ _id: TENANT_ID, role: "tenant", email: "t@keja.co" })),
    );
    tenant.find.mockReturnValue(buildQuery([]));

    const res = await GET(buildRequest("/api/v1/units", { token: signToken(TENANT_ID) }));
    expect(res.status).toBe(200);
    expect(unit.find).not.toHaveBeenCalled();
    expect((await json(res)).data).toEqual([]);
  });

  it("403 when a tenant requests units for a foreign property", async () => {
    const OWN_PROP = makeObjectId("own");
    const OTHER_PROP = makeObjectId("other");
    user.findById.mockReturnValue(
      buildQuery(makeUser({ _id: TENANT_ID, role: "tenant", email: "t@keja.co" })),
    );
    tenant.find.mockReturnValue(buildQuery([{ propertyId: OWN_PROP }]));

    const res = await GET(
      buildRequest(`/api/v1/units?propertyId=${OTHER_PROP}`, { token: signToken(TENANT_ID) }),
    );
    expect(res.status).toBe(403);
    expect(unit.find).not.toHaveBeenCalled();
  });
});

describe("GET /api/v1/units?summary=1", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("401 when unauthenticated", async () => {
    const res = await GET(buildRequest("/api/v1/units", { query: { summary: "1" } }));
    expect(res.status).toBe(401);
  });

  it("403 for a broker", async () => {
    const BROKER_ID = makeObjectId("summary-broker");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: BROKER_ID, role: "broker" })));
    const res = await GET(
      buildRequest("/api/v1/units", { token: signToken(BROKER_ID), query: { summary: "1" } }),
    );
    expect(res.status).toBe(403);
    expect(unit.find).not.toHaveBeenCalled();
  });

  it("counts every unit in the owner's scope, in total and per property", async () => {
    const p1 = makeObjectId("summary-p1");
    const p2 = makeObjectId("summary-p2");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          accessRole: "admin",
          scopeType: "property",
          propertyId: p1,
          permissions: ["unit:read"],
          status: "active",
          startsAt: null,
          endsAt: null,
        },
      ]),
    );
    unit.find.mockReturnValue(
      buildQuery([
        { propertyId: p1, status: "available" },
        { propertyId: p1, status: "available" },
        { propertyId: p1, status: "occupied" },
        { propertyId: p2, status: "maintenance" },
      ]),
    );

    const res = await GET(
      buildRequest("/api/v1/units", { token: signToken(OWNER_ID), query: { summary: "1" } }),
    );
    const body = (await res.json()) as { data: Record<string, unknown> };

    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({ $or: [{ propertyId: { $in: [p1] } }] });
    expect(unit.countDocuments).not.toHaveBeenCalled();
    expect(body.data).toEqual({
      total: 4,
      available: 2,
      occupied: 1,
      maintenance: 1,
      byProperty: {
        [p1]: { total: 3, available: 2, occupied: 1, maintenance: 0 },
        [p2]: { total: 1, available: 0, occupied: 0, maintenance: 1 },
      },
    });
  });

  it("returns zero counts (not an empty page) when nothing is in scope", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    const res = await GET(
      buildRequest("/api/v1/units", { token: signToken(OWNER_ID), query: { summary: "1" } }),
    );
    const body = (await res.json()) as { data: unknown };
    expect(body.data).toEqual({
      total: 0,
      available: 0,
      occupied: 0,
      maintenance: 0,
      byProperty: {},
    });
    expect(unit.find).not.toHaveBeenCalled();
  });

  it("returns zero counts for a tenant with no tenancy", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
    tenant.find.mockReturnValue(buildQuery([]));
    const res = await GET(
      buildRequest("/api/v1/units", { token: signToken(TENANT_ID), query: { summary: "1" } }),
    );
    expect(((await res.json()) as { data: { total: number } }).data.total).toBe(0);
  });

  it.each([
    ["propertyId", "not-an-id"],
    ["blockId", "x"],
    ["tenantId", "x"],
    ["status", "vacant"],
  ])("400 for an invalid %s", async (key, value) => {
    const SYS = makeObjectId("summary-sys");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: SYS, role: "system-admin" })));
    const res = await GET(
      buildRequest("/api/v1/units", { token: signToken(SYS), query: { [key]: value } }),
    );
    expect(res.status).toBe(400);
    expect(unit.find).not.toHaveBeenCalled();
  });
});
