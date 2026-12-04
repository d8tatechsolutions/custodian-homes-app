/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken, withParams } from "@/test/utils/api-request";
import { makeObjectId, makeUnit, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Application", () => ({ Application: getModelStubs().application }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/lib/attributions", () => ({
  confirmAttributionForLease: vi.fn().mockResolvedValue(null),
}));
const moveIn = vi.hoisted(() => ({ startMoveIn: vi.fn() }));
vi.mock("@/lib/move-in", async () => {
  const { MoveInError } = await vi.importActual<typeof import("@/lib/move-in")>("@/lib/move-in");
  return { MoveInError, startMoveIn: moveIn.startMoveIn };
});
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));

import { DELETE, PATCH } from "@/app/api/v1/applications/[id]/route";
import { MoveInError } from "@/lib/move-in";
import { notifyUser } from "@/lib/notifications";

const { user, application, tenant, unit, lease, property, managementAssignment } = getModelStubs();

const OWNER_ID = makeObjectId("admin");
const CUSTODIAN_ID = makeObjectId("custodian");
const CARETAKER_ID = makeObjectId("caretaker");
const TENANT_ID = makeObjectId("tenant");
const TENANT_DOC_ID = makeObjectId("tenant-doc");
const PROP_ID = makeObjectId("prop");
const UNIT_ID = makeObjectId("unit");
const APP_ID = makeObjectId("app");

function appDoc(overrides: Record<string, unknown> = {}) {
  const doc = {
    _id: APP_ID,
    propertyId: PROP_ID,
    ownerId: OWNER_ID,
    applicantUserId: TENANT_ID,
    applicantName: "Amina",
    applicantEmail: "amina@home.co",
    status: "pending",
    decisionNote: "",
    decidedById: "",
    save: vi.fn<() => Promise<unknown>>(),
    toObject: vi.fn<() => unknown>(),
    ...overrides,
  };
  doc.save.mockResolvedValue(doc);
  doc.toObject.mockReturnValue(doc);
  return doc;
}

function authOwner() {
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
}

function authTenant() {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: TENANT_ID, role: "tenant" })));
}

describe("PATCH /api/v1/applications/[id]", () => {
  beforeEach(() => {
    resetModelStubs();
    vi.mocked(notifyUser).mockClear();
    moveIn.startMoveIn.mockReset();
    moveIn.startMoveIn.mockResolvedValue({
      invoiceId: "inv-move-in",
      amountDue: 90_000,
      reservedUntil: new Date("2026-12-11T00:00:00Z"),
    });
    application.updateOne.mockResolvedValue({ modifiedCount: 1 });
    application.find.mockReturnValue(buildQuery([]));
    property.findOne.mockReturnValue(buildQuery({ _id: PROP_ID, lifecycleState: "active" }));
    unit.findById.mockReturnValue(
      buildQuery(makeUnit({ _id: UNIT_ID, propertyId: PROP_ID, status: "available" })),
    );
  });

  it("401 when unauthenticated", async () => {
    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        body: { status: "approved" },
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(401);
  });

  it("404 when the application does not exist", async () => {
    authOwner();
    application.findById.mockResolvedValue(null);
    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "approved" },
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(404);
  });

  it("400 for an invalid decision payload", async () => {
    authOwner();
    application.findById.mockResolvedValue(appDoc());
    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "pending" },
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(400);
  });

  it("403 when a caretaker decides an application outside their assigned properties", async () => {
    user.findById.mockReturnValue(
      buildQuery(
        makeUser({
          _id: CARETAKER_ID,
          role: "caretaker",
          privileges: ["manage_tenants"] as never,
        }),
      ),
    );
    application.findById.mockResolvedValue(appDoc());
    property.findOne.mockReturnValue(buildQuery(null));

    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(CARETAKER_ID),
        body: { status: "rejected" },
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(403);
  });

  it("allows a caretaker to decide an application in an assigned property", async () => {
    user.findById.mockReturnValue(
      buildQuery(
        makeUser({
          _id: CARETAKER_ID,
          role: "caretaker",
          privileges: ["manage_tenants"] as never,
        }),
      ),
    );
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: CARETAKER_ID,
          accessRole: "caretaker",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["application:manage"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    application.findById.mockResolvedValue(appDoc());
    property.findOne.mockReturnValue(buildQuery({ _id: PROP_ID }));

    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(CARETAKER_ID),
        body: { status: "rejected" },
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(200);
  });

  it("403 when a custodian decides a foreign owner's application", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: CUSTODIAN_ID, role: "custodian" })));
    application.findById.mockResolvedValue(appDoc());
    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(CUSTODIAN_ID),
        body: { status: "approved" },
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(403);
  });

  it("lets the owner approve an application", async () => {
    authOwner();
    const doc = appDoc();
    application.findById.mockResolvedValue(doc);
    tenant.findOne.mockReturnValue(buildQuery(null));
    tenant.create.mockResolvedValue({ _id: makeObjectId("created-tenant") });

    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "approved", decisionNote: "Welcome" },
      }),
      withParams(APP_ID),
    );

    expect(res.status).toBe(200);
    expect(doc.status).toBe("approved");
    expect(doc.decidedById).toBe(OWNER_ID);
    expect(doc.decisionNote).toBe("Welcome");
    expect(doc.save).toHaveBeenCalled();
    // Approving admits the applicant as a tenant of the property.
    expect(tenant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: PROP_ID,
        ownerId: OWNER_ID,
        email: "amina@home.co",
        status: "active",
        userId: TENANT_ID,
      }),
    );
  });

  it("binds an existing tenant instead of duplicating on approval", async () => {
    authOwner();
    const doc = appDoc();
    application.findById.mockResolvedValue(doc);
    tenant.findOne.mockReturnValue(buildQuery({ _id: makeObjectId("existing") }));
    tenant.updateOne.mockResolvedValue({ modifiedCount: 1 });

    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "approved" },
      }),
      withParams(APP_ID),
    );

    expect(res.status).toBe(200);
    expect(tenant.create).not.toHaveBeenCalled();
    expect(tenant.updateOne).toHaveBeenCalledWith(
      { _id: makeObjectId("existing") },
      expect.objectContaining({
        $set: expect.objectContaining({ userId: TENANT_ID, status: "active" }),
      }),
    );
  });

  it("does not admit a tenant when rejecting", async () => {
    authOwner();
    const doc = appDoc();
    application.findById.mockResolvedValue(doc);

    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "rejected" },
      }),
      withParams(APP_ID),
    );

    expect(res.status).toBe(200);
    expect(tenant.create).not.toHaveBeenCalled();
    expect(tenant.updateOne).not.toHaveBeenCalled();
  });

  it("approving with a unit holds it and sends the move-in invoice; nobody moves in yet (TEN-1)", async () => {
    authOwner();
    const doc = appDoc({ unitId: UNIT_ID });
    application.findById.mockResolvedValue(doc);
    tenant.findOne.mockReturnValue(buildQuery(null));
    tenant.create.mockResolvedValue({ _id: TENANT_DOC_ID });

    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "approved" },
      }),
      withParams(APP_ID),
    );

    expect(res.status).toBe(200);
    expect(doc.status).toBe("approved");
    expect(moveIn.startMoveIn).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: String(TENANT_DOC_ID),
        application: expect.objectContaining({
          unitId: String(UNIT_ID),
          applicantUserId: TENANT_ID,
        }),
      }),
    );
    expect((doc as unknown as { moveIn: { status: string } }).moveIn.status).toBe(
      "awaiting_payment",
    );
    // Not occupied and no lease until the move-in invoice is paid.
    expect(unit.findOneAndUpdate).not.toHaveBeenCalled();
    expect(lease.create).not.toHaveBeenCalled();
  });

  it("keeps the application pending when the move-in can't start (the unit is taken)", async () => {
    authOwner();
    const doc = appDoc({ unitId: UNIT_ID });
    application.findById.mockResolvedValue(doc);
    tenant.findOne.mockReturnValue(buildQuery(null));
    tenant.create.mockResolvedValue({ _id: TENANT_DOC_ID });
    moveIn.startMoveIn.mockRejectedValue(new MoveInError("That unit is no longer vacant", 409));

    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "approved" },
      }),
      withParams(APP_ID),
    );

    expect(res.status).toBe(409);
    expect(doc.status).toBe("pending");
    expect(doc.save).not.toHaveBeenCalled();
    // The claim is released so it can be approved again.
    expect(application.updateOne).toHaveBeenLastCalledWith(
      { _id: APP_ID },
      { $set: { "moveIn.status": "none" } },
    );
  });

  it("a double click never starts two move-ins", async () => {
    authOwner();
    application.findById.mockResolvedValue(appDoc({ unitId: UNIT_ID }));
    application.updateOne.mockResolvedValue({ modifiedCount: 0 });

    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "approved" },
      }),
      withParams(APP_ID),
    );

    expect(res.status).toBe(409);
    expect(moveIn.startMoveIn).not.toHaveBeenCalled();
  });

  it("the other open applications for the same unit are declined and told (TEN-4)", async () => {
    authOwner();
    application.findById.mockResolvedValue(appDoc({ unitId: UNIT_ID }));
    tenant.findOne.mockReturnValue(buildQuery(null));
    tenant.create.mockResolvedValue({ _id: TENANT_DOC_ID });
    const OTHER_APP = makeObjectId("other-app");
    const OTHER_USER = makeObjectId("other-user");
    application.find.mockReturnValue(
      buildQuery([{ _id: OTHER_APP, applicantUserId: OTHER_USER, propertyId: PROP_ID }]),
    );

    await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "approved" },
      }),
      withParams(APP_ID),
    );

    expect(application.updateOne).toHaveBeenCalledWith(
      { _id: OTHER_APP, status: "pending" },
      { $set: expect.objectContaining({ status: "rejected" }) },
    );
    expect(notifyUser).toHaveBeenCalledWith(
      OTHER_USER,
      expect.objectContaining({ type: "application:decided", link: `/properties/${PROP_ID}` }),
    );
  });

  it("is idempotent when re-approving an already approved application", async () => {
    authOwner();
    const doc = appDoc({ unitId: UNIT_ID, status: "approved" });
    application.findById.mockResolvedValue(doc);

    const res = await PATCH(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "approved" },
      }),
      withParams(APP_ID),
    );

    expect(res.status).toBe(200);
    expect(tenant.create).not.toHaveBeenCalled();
    expect(tenant.updateOne).not.toHaveBeenCalled();
    expect(unit.findOneAndUpdate).not.toHaveBeenCalled();
    expect(lease.create).not.toHaveBeenCalled();
    expect(doc.save).toHaveBeenCalled();
  });
});

describe("DELETE /api/v1/applications/[id]", () => {
  beforeEach(() => {
    resetModelStubs();
    property.findOne.mockReturnValue(buildQuery({ _id: PROP_ID, lifecycleState: "active" }));
    unit.findById.mockReturnValue(
      buildQuery(makeUnit({ _id: UNIT_ID, propertyId: PROP_ID, status: "available" })),
    );
  });

  it("401 when unauthenticated", async () => {
    const res = await DELETE(
      buildRequest(`/api/v1/applications/${APP_ID}`, { method: "DELETE" }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(401);
  });

  it("404 when the application does not exist", async () => {
    authTenant();
    application.findById.mockReturnValue(buildQuery(null));
    const res = await DELETE(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "DELETE",
        token: signToken(TENANT_ID),
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(404);
  });

  it("403 when a different tenant withdraws it", async () => {
    authTenant();
    application.findById.mockReturnValue(
      buildQuery({ applicantUserId: makeObjectId("someone-else"), status: "pending" }),
    );
    const res = await DELETE(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "DELETE",
        token: signToken(TENANT_ID),
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(403);
  });

  it("400 when the application is not pending", async () => {
    authTenant();
    application.findById.mockReturnValue(
      buildQuery({ applicantUserId: TENANT_ID, status: "approved" }),
    );
    const res = await DELETE(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "DELETE",
        token: signToken(TENANT_ID),
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(400);
  });

  it("lets the owning tenant withdraw a pending application", async () => {
    authTenant();
    application.findById.mockReturnValue(
      buildQuery({ applicantUserId: TENANT_ID, status: "pending" }),
    );
    application.softDeleteById.mockResolvedValue({ modifiedCount: 1 });

    const res = await DELETE(
      buildRequest(`/api/v1/applications/${APP_ID}`, {
        method: "DELETE",
        token: signToken(TENANT_ID),
      }),
      withParams(APP_ID),
    );
    expect(res.status).toBe(200);
    expect(application.softDeleteById).toHaveBeenCalledWith(APP_ID);
  });
});
