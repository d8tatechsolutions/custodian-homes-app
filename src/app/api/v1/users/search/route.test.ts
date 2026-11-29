/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

// These route tests stub the database per test. authenticateSession also checks the
// account is active and the token is not revoked (covered in auth-scope.test.ts);
// here it reads the token only, as the routes did before that check existed.
vi.mock("@/models/TeamMembership", () => ({ TeamMembership: getModelStubs().teamMembership }));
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
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));

import { GET } from "@/app/api/v1/users/search/route";

const { user, property, managementAssignment } = getModelStubs();
const PROP_ID = makeObjectId("prop");

const OWNER_ID = makeObjectId("admin");
const ADMIN_ID = makeObjectId("admin");
const CARE_ID = makeObjectId("care");
const TENANT_USER_ID = makeObjectId("tenant-user");

function ownerDoc() {
  return makeUser({ _id: OWNER_ID, role: "admin" });
}

function caretakerDoc(privileges: string[]) {
  return makeUser({
    _id: CARE_ID,
    role: "caretaker",
    privileges: privileges as ReturnType<typeof makeUser>["privileges"],
  });
}

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

describe("GET /api/v1/users/search", () => {
  beforeEach(() => {
    resetModelStubs();
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
  });

  it("401 when unauthenticated", async () => {
    const res = await GET(buildRequest("/api/v1/users/search?email=a@b.co"));
    expect(res.status).toBe(401);
  });

  it("400 when neither email nor phone is provided", async () => {
    const res = await GET(buildRequest("/api/v1/users/search", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(400);
  });

  it("403 for a tenant user in a privileged link flow", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_USER_ID, role: "tenant" })));
    const res = await GET(
      buildRequest("/api/v1/users/search?email=a@b.co&role=caretaker", {
        token: signToken(TENANT_USER_ID),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("403 for a caretaker without manage_tenants in a privileged link flow", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc([])));
    const res = await GET(
      buildRequest("/api/v1/users/search?email=a@b.co&role=caretaker", {
        token: signToken(CARE_ID),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("lets a tenant look up a staff contact by email and return only minimal fields", async () => {
    const found = makeUser({
      _id: makeObjectId("found-caretaker"),
      name: "John Kiprono",
      email: "care@keja.co",
      role: "caretaker",
      isActive: true,
    });
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_USER_ID, role: "tenant" })));
    user.findOne.mockReturnValue(buildQuery(found));

    const res = await GET(
      buildRequest("/api/v1/users/search?email=care@keja.co", {
        token: signToken(TENANT_USER_ID),
      }),
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual([
      { id: found._id, name: "John Kiprono", role: "caretaker" },
    ]);
  });

  it("returns an empty lookup when the contact is not a staff role", async () => {
    const found = makeUser({
      _id: makeObjectId("found-tenant"),
      email: "other@keja.co",
      role: "tenant",
      isActive: true,
    });
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_USER_ID, role: "tenant" })));
    user.findOne.mockReturnValue(buildQuery(found));

    const res = await GET(
      buildRequest("/api/v1/users/search?email=other@keja.co", {
        token: signToken(TENANT_USER_ID),
      }),
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual([]);
  });

  it("caretaker with manage_tenants is allowed", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc(["manage_tenants"])));
    user.findOne.mockReturnValue(buildQuery(null));
    const res = await GET(
      buildRequest("/api/v1/users/search?email=a@b.co", { token: signToken(CARE_ID) }),
    );
    expect(res.status).toBe(200);
  });

  it("returns the matched user with hasVerifiedEmail", async () => {
    const found = makeUser({
      _id: makeObjectId("found"),
      name: "Found User",
      email: "found@keja.co",
      role: "tenant",
      isActive: true,
      isVerified: true,
    });
    user.findOne.mockReturnValue(buildQuery(found));

    const res = await GET(
      buildRequest("/api/v1/users/search?email=FOUND@keja.co&role=caretaker", {
        token: signToken(OWNER_ID),
      }),
    );
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.data).toHaveLength(1);
    expect((body.data as Array<Record<string, unknown>>)[0]).toMatchObject({
      id: found._id,
      name: "Found User",
      email: "found@keja.co",
      role: "tenant",
      isActive: true,
      hasVerifiedEmail: true,
    });
    expect(user.findOne).toHaveBeenCalledWith({ email: "found@keja.co" });
  });

  it("returns an empty array when nothing matches", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: ADMIN_ID, role: "system-admin" })));
    user.findOne.mockReturnValue(buildQuery(null));
    const res = await GET(
      buildRequest("/api/v1/users/search?phone=0712345678", { token: signToken(ADMIN_ID) }),
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual([]);
    expect(user.findOne).toHaveBeenCalledWith({ phone: "+254712345678" });
  });

  it("allows a custodian to check an existing caretaker for their owner", async () => {
    const custodian = makeUser({
      _id: makeObjectId("custodian"),
      role: "custodian",
    });
    const found = makeUser({
      _id: makeObjectId("found-caretaker"),
      name: "Existing Caretaker",
      email: "care@keja.co",
      role: "caretaker",
      isActive: true,
      isVerified: true,
    });
    user.findById.mockReturnValue(buildQuery(custodian));
    user.findOne.mockReturnValue(buildQuery(found));
    // Only the custodian works on the owner's property; the caretaker is on no team yet.
    managementAssignment.find.mockImplementation((filter: Record<string, unknown>) =>
      buildQuery(
        filter.principalUserId === custodian._id
          ? [
              {
                principalUserId: custodian._id,
                accessRole: "custodian",
                scopeType: "property",
                propertyId: PROP_ID,
                status: "active",
              },
            ]
          : [],
      ),
    );
    property.find.mockReturnValue(buildQuery([{ _id: PROP_ID, ownerId: OWNER_ID }]));

    const res = await GET(
      buildRequest("/api/v1/users/search", {
        token: signToken(custodian._id),
        query: { email: found.email ?? "", role: "caretaker" },
      }),
    );

    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual([
      expect.objectContaining({
        id: found._id,
        role: "caretaker",
        canLink: true,
      }),
    ]);
  });

  it("marks a matching account as not linkable when its role differs", async () => {
    const found = makeUser({
      _id: makeObjectId("found-tenant"),
      email: "tenant@keja.co",
      role: "tenant",
    });
    user.findOne.mockReturnValue(buildQuery(found));

    const res = await GET(
      buildRequest("/api/v1/users/search", {
        token: signToken(OWNER_ID),
        query: { email: "tenant@keja.co", role: "caretaker" },
      }),
    );

    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual([
      expect.objectContaining({
        role: "tenant",
        canLink: false,
        linkReason: "This contact is already registered to a different role.",
      }),
    ]);
  });

  it("returns a conflict if email and phone belong to different accounts", async () => {
    const emailUser = makeUser({ _id: makeObjectId("email-user"), email: "a@keja.co" });
    const phoneUser = makeUser({ _id: makeObjectId("phone-user"), phone: "+254712345678" });
    user.findOne
      .mockReturnValueOnce(buildQuery(emailUser))
      .mockReturnValueOnce(buildQuery(phoneUser));

    const res = await GET(
      buildRequest("/api/v1/users/search", {
        token: signToken(OWNER_ID),
        query: { email: "a@keja.co", phone: "+254712345678", role: "caretaker" },
      }),
    );

    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe("Email and phone belong to different accounts");
  });

  it("forbids a custodian from searching outside their owner's portfolio", async () => {
    const custodian = makeUser({
      _id: makeObjectId("custodian"),
      role: "custodian",
    });
    user.findById.mockReturnValue(buildQuery(custodian));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: custodian._id,
          accessRole: "custodian",
          scopeType: "property",
          propertyId: PROP_ID,
          status: "active",
        },
      ]),
    );
    property.find.mockReturnValue(buildQuery([{ _id: PROP_ID, ownerId: OWNER_ID }]));

    const res = await GET(
      buildRequest("/api/v1/users/search", {
        token: signToken(custodian._id),
        query: {
          email: "care@keja.co",
          ownerId: makeObjectId("other-owner"),
          role: "caretaker",
        },
      }),
    );

    expect(res.status).toBe(403);
  });
});
