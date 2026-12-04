/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashLinkToken } from "@/lib/link-tokens";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

// These route tests stub the database per test. authenticateSession also checks the
// account is active and the token is not revoked (covered in auth-scope.test.ts);
// here it reads the token only, as the routes did before that check existed.
vi.mock("@/models/TeamMembership", () => ({ TeamMembership: getModelStubs().teamMembership }));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));
vi.mock("@/lib/auth-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth-scope")>();
  const { authenticate } = await import("@/lib/permissions");
  return { ...actual, authenticateSession: async (request: Request) => authenticate(request) };
});

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/audit", () => ({
  writeAuditEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/lib/email", () => ({
  sendInviteEmail: vi.fn(),
}));

import { GET, POST } from "@/app/api/v1/caretakers/route";
import { writeAuditEvent } from "@/lib/audit";
import { sendInviteEmail } from "@/lib/email";

const { user, property, managementAssignment } = getModelStubs();
const PROP_ID = makeObjectId("prop");

const OWNER_ID = makeObjectId("admin");
const OTHER_OWNER_ID = makeObjectId("other-owner");
const CARE_1 = makeObjectId("care-1");
const CARE_2 = makeObjectId("care-2");

function ownerDoc() {
  return makeUser({ _id: OWNER_ID, role: "admin" });
}

function adminDoc() {
  return makeUser({ _id: makeObjectId("admin"), role: "system-admin" });
}

function caretakerRow(overrides: Partial<ReturnType<typeof makeUser>> = {}) {
  return makeUser({
    _id: CARE_1,
    role: "caretaker",
    privileges: ["manage_tenants"],
    ...overrides,
  });
}

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

describe("GET /api/v1/caretakers", () => {
  beforeEach(() => {
    resetModelStubs();
    vi.mocked(writeAuditEvent).mockClear();
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
  });

  it("401 when unauthenticated", async () => {
    const res = await GET(buildRequest("/api/v1/caretakers"));
    expect(res.status).toBe(401);
  });

  it("401 for an inactive user", async () => {
    user.findById.mockReturnValue(buildQuery({ ...ownerDoc(), isActive: false }));
    const res = await GET(buildRequest("/api/v1/caretakers", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(401);
  });

  it("403 for a caretaker", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerRow({ _id: makeObjectId("self") })));
    const res = await GET(buildRequest("/api/v1/caretakers", { token: signToken(CARE_1) }));
    expect(res.status).toBe(403);
  });

  it("403 for a tenant", async () => {
    user.findById.mockReturnValue(
      buildQuery(makeUser({ _id: makeObjectId("tenant"), role: "tenant" })),
    );
    const res = await GET(
      buildRequest("/api/v1/caretakers", { token: signToken(makeObjectId("tenant")) }),
    );
    expect(res.status).toBe(403);
  });

  it("owner sees only caretakers they manage", async () => {
    const rows = [caretakerRow(), caretakerRow({ _id: CARE_2, name: "Zena W" })];
    const chain = buildQuery(rows);
    user.find.mockReturnValue(chain);
    property.find.mockReturnValue(buildQuery([{ _id: PROP_ID, ownerId: OWNER_ID }]));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: CARE_1,
          accessRole: "caretaker",
          scopeType: "property",
          propertyId: PROP_ID,
          status: "active",
        },
      ]),
    );
    managementAssignment.aggregate.mockResolvedValue([{ _id: CARE_1, count: 3 }]);

    const res = await GET(buildRequest("/api/v1/caretakers", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    expect(user.find).toHaveBeenCalledWith({
      role: "caretaker",
      _id: { $in: [CARE_1] },
    });
    expect(chain.select).toHaveBeenCalledWith("name email phone privileges userCode staffTitle");
    expect(managementAssignment.aggregate).toHaveBeenCalled();
    const data = (await json(res)).data as Array<Record<string, unknown>>;
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({
      id: CARE_1,
      name: "Test Owner",
      privileges: ["manage_tenants"],
      propertyCount: 3,
    });
    expect(data[1]).toMatchObject({ id: CARE_2, propertyCount: 0 });
  });

  it("returns active caretaker choices without contact details for property assignment", async () => {
    const chain = buildQuery([caretakerRow()]);
    user.find.mockReturnValue(chain);
    property.find.mockReturnValue(buildQuery([{ _id: PROP_ID, ownerId: OWNER_ID }]));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: CARE_1,
          accessRole: "caretaker",
          scopeType: "property",
          propertyId: PROP_ID,
          status: "active",
        },
      ]),
    );
    managementAssignment.aggregate.mockResolvedValue([]);

    const res = await GET(
      buildRequest("/api/v1/caretakers", {
        token: signToken(OWNER_ID),
        query: { forPropertyAssignment: "true" },
      }),
    );

    expect(res.status).toBe(200);
    expect(user.find).toHaveBeenCalledWith({
      role: "caretaker",
      isActive: { $ne: false },
      isVerified: { $ne: false },
      _id: { $in: [CARE_1] },
    });
    expect(chain.select).toHaveBeenCalledWith("name");
    const data = (await json(res)).data as Array<Record<string, unknown>>;
    expect(data[0].email).toBeUndefined();
    expect(data[0].phone).toBe("");
  });

  it("owner may pass their own ownerId filter", async () => {
    user.find.mockReturnValue(buildQuery([]));
    property.find.mockReturnValue(buildQuery([]));
    managementAssignment.aggregate.mockResolvedValue([]);
    const res = await GET(
      buildRequest(`/api/v1/caretakers?ownerId=${OWNER_ID}`, { token: signToken(OWNER_ID) }),
    );
    expect(res.status).toBe(200);
    expect(user.find).toHaveBeenCalledWith({ role: "caretaker", _id: { $in: [] } });
  });

  it("403 when an owner asks for a foreign ownerId filter", async () => {
    const res = await GET(
      buildRequest(`/api/v1/caretakers?ownerId=${OTHER_OWNER_ID}`, { token: signToken(OWNER_ID) }),
    );
    expect(res.status).toBe(403);
  });

  it("system-admin sees all caretakers and can filter by any ownerId", async () => {
    user.findById.mockReturnValue(buildQuery(adminDoc()));
    const rows = [caretakerRow()];
    user.find.mockReturnValue(buildQuery(rows));
    property.find.mockReturnValue(buildQuery([{ _id: PROP_ID, ownerId: OWNER_ID }]));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: CARE_1,
          accessRole: "caretaker",
          scopeType: "property",
          propertyId: PROP_ID,
          status: "active",
        },
      ]),
    );
    managementAssignment.aggregate.mockResolvedValue([{ _id: CARE_1, count: 1 }]);

    const res = await GET(
      buildRequest(`/api/v1/caretakers?ownerId=${OWNER_ID}`, { token: signToken(adminDoc()._id) }),
    );
    expect(res.status).toBe(200);
    expect(user.find).toHaveBeenCalledWith({ role: "caretaker", _id: { $in: [CARE_1] } });
  });

  it("skips the propertyCount aggregate when there are no caretakers", async () => {
    user.find.mockReturnValue(buildQuery([]));
    const res = await GET(buildRequest("/api/v1/caretakers", { token: signToken(OWNER_ID) }));
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual([]);
    expect(managementAssignment.aggregate).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/caretakers", () => {
  beforeEach(() => {
    resetModelStubs();
    vi.mocked(sendInviteEmail).mockReset();
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
  });

  it("401 when unauthenticated", async () => {
    const res = await POST(
      buildRequest("/api/v1/caretakers", {
        method: "POST",
        body: { email: "new@care.co" },
      }),
    );
    expect(res.status).toBe(401);
  });

  it("403 for a caretaker", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerRow()));
    const res = await POST(
      buildRequest("/api/v1/caretakers", {
        method: "POST",
        token: signToken(CARE_1),
        headers: { "x-forwarded-for": "203.0.113.90" },
        body: { email: "new@care.co" },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("lets a custodian list caretakers under their owner", async () => {
    const custodian = makeUser({
      _id: makeObjectId("custodian"),
      role: "custodian",
    });
    user.findById.mockReturnValue(buildQuery(custodian));
    user.find.mockReturnValue(buildQuery([]));
    managementAssignment.find
      .mockReturnValueOnce(
        buildQuery([
          {
            principalUserId: custodian._id,
            accessRole: "custodian",
            scopeType: "property",
            propertyId: PROP_ID,
            status: "active",
          },
        ]),
      )
      .mockReturnValue(buildQuery([]));
    property.find.mockReturnValue(buildQuery([{ _id: PROP_ID, ownerId: OWNER_ID }]));

    const res = await GET(buildRequest("/api/v1/caretakers", { token: signToken(custodian._id) }));
    expect(res.status).toBe(200);
    expect(user.find).toHaveBeenCalledWith({ role: "caretaker", _id: { $in: [] } });
  });

  it("lets a custodian invite a caretaker under their owner", async () => {
    const custodian = makeUser({
      _id: makeObjectId("custodian"),
      role: "custodian",
    });
    user.findById.mockReturnValue(buildQuery(custodian));
    user.findOne.mockReturnValue(buildQuery(null));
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
    const created = makeUser({
      _id: CARE_2,
      role: "caretaker",
      name: "New Care",
      email: "new@care.co",
      isActive: false,
    });
    user.create.mockResolvedValue(created);

    const res = await POST(
      buildRequest("/api/v1/caretakers", {
        method: "POST",
        token: signToken(custodian._id),
        body: { email: "new@care.co", name: "New Care" },
      }),
    );
    expect(res.status).toBe(201);
    expect(user.create).toHaveBeenCalledWith(expect.objectContaining({ role: "caretaker" }));
  });

  it("system-admin requires an active ownerId", async () => {
    user.findById.mockReturnValue(buildQuery(adminDoc()));
    const res = await POST(
      buildRequest("/api/v1/caretakers", {
        method: "POST",
        token: signToken(adminDoc()._id),
        body: { email: "new@care.co" },
      }),
    );
    expect(res.status).toBe(400);
    expect(user.create).not.toHaveBeenCalled();
  });

  it("lets an owner invite to their own team without naming an owner, even with no property yet", async () => {
    // Owner lookup finds the owner; the contact lookup finds no existing account.
    user.findOne.mockImplementation((filter: Record<string, unknown>) =>
      buildQuery(filter.role === "admin" ? ownerDoc() : null),
    );
    managementAssignment.find.mockReturnValue(buildQuery([]));
    user.create.mockResolvedValue(
      makeUser({ _id: CARE_2, role: "caretaker", email: "new@care.co", isActive: false }),
    );

    const res = await POST(
      buildRequest("/api/v1/caretakers", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { email: "new@care.co" },
      }),
    );
    expect(res.status).toBe(201);
    expect(user.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: OWNER_ID, role: "admin" }),
    );
    expect(user.create).toHaveBeenCalledWith(expect.objectContaining({ role: "caretaker" }));
  });

  it("403 when an owner names an owner they do not manage", async () => {
    user.findOne.mockImplementation((filter: Record<string, unknown>) =>
      buildQuery(filter.role === "admin" ? makeUser({ _id: OTHER_OWNER_ID, role: "admin" }) : null),
    );
    managementAssignment.find.mockReturnValue(buildQuery([]));

    const res = await POST(
      buildRequest("/api/v1/caretakers", {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { email: "new@care.co", ownerId: OTHER_OWNER_ID },
      }),
    );
    expect(res.status).toBe(403);
    expect(user.create).not.toHaveBeenCalled();
  });

  function setupSuccessfulCreate() {
    const custodian = makeUser({ _id: makeObjectId("custodian"), role: "custodian" });
    user.findById.mockReturnValue(buildQuery(custodian));
    user.findOne.mockReturnValue(buildQuery(null));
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
    user.create.mockResolvedValue(
      makeUser({
        _id: CARE_2,
        role: "caretaker",
        name: "New Care",
        email: "new@care.co",
        isActive: false,
      }),
    );
    return custodian;
  }

  it("emails the invite link and stores only its fingerprint", async () => {
    const custodian = setupSuccessfulCreate();
    vi.mocked(sendInviteEmail).mockResolvedValue(true);

    const res = await POST(
      buildRequest("/api/v1/caretakers", {
        method: "POST",
        token: signToken(custodian._id),
        body: { email: "new@care.co", name: "New Care" },
      }),
    );

    expect(res.status).toBe(201);
    const createArgs = user.create.mock.calls[0]?.[0] as Record<string, unknown>;
    const sentToken = vi.mocked(sendInviteEmail).mock.calls.at(-1)?.[3] as string;
    expect(sendInviteEmail).toHaveBeenLastCalledWith(
      "new@care.co",
      "New Care",
      "caretaker",
      sentToken,
      "en",
    );
    expect(createArgs.verificationToken).toBe(hashLinkToken(sentToken));
    expect(createArgs.verificationToken).not.toBe(sentToken);
    expect((await json(res)).emailSent).toBe(true);
  });

  it("keeps 201 and adds a warning when the invite email fails", async () => {
    const custodian = setupSuccessfulCreate();
    vi.mocked(sendInviteEmail).mockResolvedValue(false);

    const res = await POST(
      buildRequest("/api/v1/caretakers", {
        method: "POST",
        token: signToken(custodian._id),
        body: { email: "new@care.co", name: "New Care" },
      }),
    );

    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.emailSent).toBe(false);
    expect(body.warning).toBe(
      "Account created, but the invitation email could not be sent. Contact support.",
    );
    expect(body.data).toBeDefined();
  });
});
