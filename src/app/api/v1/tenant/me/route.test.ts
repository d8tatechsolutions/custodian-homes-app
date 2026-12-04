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

vi.mock("@/lib/tenant-account", () => ({
  linkTenantRecords: vi.fn().mockResolvedValue(1),
}));
vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Tenant", () => ({
  Tenant: getModelStubs().tenant,
  TENANT_SAFE_FIELDS:
    "name email phone propertyId ownerId status joinedAt notes createdAt updatedAt",
}));

import { GET } from "@/app/api/v1/tenant/me/route";
import { linkTenantRecords } from "@/lib/tenant-account";

const { user, tenant } = getModelStubs();

const TENANT_ID = makeObjectId("tenant");
const TENANT_DOC_ID = makeObjectId("tenantdoc");
const PROP_ID = makeObjectId("prop");

function tenancyDoc(overrides: Record<string, unknown> = {}) {
  return {
    _id: TENANT_DOC_ID,
    name: "Amina",
    email: "amina@home.co",
    propertyId: PROP_ID,
    ownerId: makeObjectId("admin"),
    status: "active",
    ...overrides,
  };
}

function tenantUser() {
  user.findById.mockReturnValue(
    buildQuery(makeUser({ _id: TENANT_ID, role: "tenant", email: "amina@home.co" })),
  );
}

describe("GET /api/v1/tenant/me", () => {
  beforeEach(() => {
    resetModelStubs();
    vi.mocked(linkTenantRecords).mockClear();
  });

  it("401 when unauthenticated", async () => {
    const res = await GET(buildRequest("/api/v1/tenant/me"));
    expect(res.status).toBe(401);
  });

  it("403 for a non-tenant role", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ role: "admin" })));
    const res = await GET(buildRequest("/api/v1/tenant/me", { token: signToken(TENANT_ID) }));
    expect(res.status).toBe(403);
  });

  it("returns the tenancy bound to the userId", async () => {
    tenantUser();
    tenant.find.mockReturnValue(buildQuery([tenancyDoc()]));

    const res = await GET(buildRequest("/api/v1/tenant/me", { token: signToken(TENANT_ID) }));
    expect(res.status).toBe(200);
    expect(tenant.find).toHaveBeenCalledWith({ userId: TENANT_ID, deletedAt: null });
    const json = await res.json();
    expect(Array.isArray(json.data)).toBe(true);
    expect(json.data[0]).toMatchObject({ _id: TENANT_DOC_ID, propertyId: PROP_ID });
    // The property's notice to move out, default 30 days (decision DEP-4).
    expect(json.data[0].noticeDays).toBe(30);
  });

  it("falls back to an email match and heals the link", async () => {
    tenantUser();
    tenant.find.mockReturnValueOnce(buildQuery([])).mockReturnValueOnce(buildQuery([tenancyDoc()]));

    const res = await GET(buildRequest("/api/v1/tenant/me", { token: signToken(TENANT_ID) }));
    expect(res.status).toBe(200);
    expect(tenant.find).toHaveBeenNthCalledWith(2, {
      email: "amina@home.co",
      deletedAt: null,
    });
    expect(vi.mocked(linkTenantRecords)).toHaveBeenCalledWith(
      { _id: { $in: [TENANT_DOC_ID] } },
      TENANT_ID,
    );
  });

  it("returns an empty list (not an error) when the tenant has no tenancy yet", async () => {
    tenantUser();
    tenant.find.mockReturnValue(buildQuery([]));

    const res = await GET(buildRequest("/api/v1/tenant/me", { token: signToken(TENANT_ID) }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual([]);
  });
});
