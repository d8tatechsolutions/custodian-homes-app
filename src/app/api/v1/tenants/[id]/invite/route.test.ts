/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId, makeProperty, makeTenant, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/audit", () => ({
  writeAuditEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Tenant", () => ({
  Tenant: getModelStubs().tenant,
  TENANT_SAFE_FIELDS: "name email phone propertyId ownerId status noAccount invitedAt",
}));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/lib/email", () => ({ sendInviteEmail: vi.fn() }));
vi.mock("@/lib/tenant-account", () => ({
  linkTenantRecords: vi.fn().mockResolvedValue(1),
}));
vi.mock("@/lib/user-identity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/user-identity")>();
  return {
    ...actual,
    createPhoneOnlyAccount: vi.fn(),
  };
});

import { POST } from "@/app/api/v1/tenants/[id]/invite/route";
import { sendInviteEmail } from "@/lib/email";
import { linkTenantRecords } from "@/lib/tenant-account";
import { createPhoneOnlyAccount } from "@/lib/user-identity";

const { user, property, tenant: tenantStub, managementAssignment } = getModelStubs();
const OWNER_ID = makeObjectId("admin");
const PROPERTY_ID = makeObjectId("p1");
const TENANT_ID = makeObjectId("t1");
const ACCOUNT_ID = makeObjectId("acct");

function offlineTenant(extra: Record<string, unknown> = {}) {
  return makeTenant({
    _id: TENANT_ID,
    name: "Baraka Mwangi",
    propertyId: PROPERTY_ID,
    ownerId: OWNER_ID,
    userId: "",
    noAccount: true,
    ...extra,
  } as Parameters<typeof makeTenant>[0]);
}

function invite(body: unknown, id = String(TENANT_ID)) {
  return POST(
    buildRequest(`/api/v1/tenants/${id}/invite`, {
      method: "POST",
      token: signToken(OWNER_ID),
      body,
    }),
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(() => {
  resetModelStubs();
  vi.mocked(sendInviteEmail).mockReset();
  vi.mocked(linkTenantRecords).mockClear();
  vi.mocked(createPhoneOnlyAccount).mockReset();
  managementAssignment.find.mockReturnValue(buildQuery([]));
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
  property.find.mockReturnValue(
    buildQuery([makeProperty({ _id: PROPERTY_ID, ownerId: OWNER_ID })]),
  );
  user.findOne.mockReturnValue(buildQuery(null));
  tenantStub.findOne.mockReturnValue(buildQuery(null));
  tenantStub.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("POST /api/v1/tenants/[id]/invite (decision 2026-12-02)", () => {
  it("400 for an invalid id, 404 for a missing tenant", async () => {
    expect((await invite({ email: "a@home.co" }, "nope")).status).toBe(400);
    tenantStub.findById.mockReturnValue(buildQuery(null));
    expect((await invite({ email: "a@home.co" })).status).toBe(404);
  });

  it("409 when the tenant already has an account", async () => {
    tenantStub.findById.mockReturnValue(
      buildQuery(offlineTenant({ noAccount: false, userId: "u" })),
    );
    expect((await invite({ email: "a@home.co" })).status).toBe(409);
  });

  it("400 without an email or phone", async () => {
    tenantStub.findById.mockReturnValue(buildQuery(offlineTenant()));
    expect((await invite({})).status).toBe(400);
  });

  it("email: creates a pending account and sends the invitation; the record links on confirm", async () => {
    tenantStub.findById.mockReturnValue(buildQuery(offlineTenant()));
    user.create.mockResolvedValue({ _id: ACCOUNT_ID });
    vi.mocked(sendInviteEmail).mockResolvedValue(true);

    const res = await invite({ email: "Baraka@Home.co" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { linked: boolean; emailSent: boolean };
    expect(body).toMatchObject({ linked: false, emailSent: true });
    expect(user.create).toHaveBeenCalledWith(
      expect.objectContaining({ email: "baraka@home.co", role: "tenant", isActive: false }),
    );
    expect(tenantStub.updateOne).toHaveBeenCalledWith(
      { _id: TENANT_ID },
      { $set: expect.objectContaining({ email: "baraka@home.co", invitedAt: expect.any(Date) }) },
    );
    expect(linkTenantRecords).not.toHaveBeenCalled();
  });

  it("phone: makes the account now, links the record and returns the one-time password", async () => {
    tenantStub.findById.mockReturnValue(buildQuery(offlineTenant()));
    vi.mocked(createPhoneOnlyAccount).mockResolvedValue({
      user: { _id: ACCOUNT_ID },
      password: "temp-pass",
    } as Awaited<ReturnType<typeof createPhoneOnlyAccount>>);

    const res = await invite({ phone: "+254712345678" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { linked: boolean; password: string };
    expect(body).toMatchObject({ linked: true, password: "temp-pass" });
    expect(linkTenantRecords).toHaveBeenCalledWith({ _id: TENANT_ID }, String(ACCOUNT_ID));
    expect(sendInviteEmail).not.toHaveBeenCalled();
  });

  it("an existing tenant account with that email is linked straight away", async () => {
    tenantStub.findById.mockReturnValue(buildQuery(offlineTenant()));
    user.findOne.mockReturnValue(
      buildQuery({
        _id: ACCOUNT_ID,
        email: "b@home.co",
        role: "tenant",
        isActive: true,
        isVerified: true,
      }),
    );

    const res = await invite({ email: "b@home.co" });
    expect(res.status).toBe(200);
    expect(linkTenantRecords).toHaveBeenCalledWith({ _id: TENANT_ID }, String(ACCOUNT_ID));
    expect(user.create).not.toHaveBeenCalled();
  });

  it("409 when the contact belongs to another kind of account", async () => {
    tenantStub.findById.mockReturnValue(buildQuery(offlineTenant()));
    user.findOne.mockReturnValue(
      buildQuery({ _id: ACCOUNT_ID, email: "c@home.co", role: "caretaker", isActive: true }),
    );
    expect((await invite({ email: "c@home.co" })).status).toBe(409);
  });

  it("409 when another tenant on the property uses the contact", async () => {
    tenantStub.findById.mockReturnValue(buildQuery(offlineTenant()));
    tenantStub.findOne.mockReturnValue(buildQuery({ _id: makeObjectId("other") }));
    expect((await invite({ email: "d@home.co" })).status).toBe(409);
  });
});
