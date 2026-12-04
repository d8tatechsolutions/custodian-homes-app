/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken, withParams } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/audit", () => ({ writeAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));

import { GET, POST } from "@/app/api/v1/tenants/[id]/leases/route";

const { user, tenant, lease, property, managementAssignment } = getModelStubs();
const OWNER_ID = makeObjectId("owner");
const CUSTODIAN_ID = makeObjectId("custodian");
const PROPERTY_ID = makeObjectId("p1");
const TENANT_ID = makeObjectId("t1");
const LEASE_ID = makeObjectId("l1");

function signedIn(id: string, role: "admin" | "custodian") {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: id, role })));
  managementAssignment.find.mockReturnValue(
    buildQuery([
      {
        principalUserId: id,
        accessRole: role,
        scopeType: "property",
        propertyId: PROPERTY_ID,
        permissions: ["tenant:manage", "lease:manage"],
        status: "active",
        startsAt: new Date("2026-01-01T00:00:00.000Z"),
        endsAt: null,
      },
    ]),
  );
}

const leaseRow = {
  _id: LEASE_ID,
  tenantId: TENANT_ID,
  propertyId: PROPERTY_ID,
  ownerId: OWNER_ID,
  rentAmount: 20_000,
  status: "active",
  startDate: new Date("2026-01-01"),
  rentChanges: [],
};

beforeEach(() => {
  resetModelStubs();
  tenant.findOne.mockReturnValue(
    buildQuery({ _id: TENANT_ID, ownerId: OWNER_ID, propertyId: PROPERTY_ID }),
  );
  property.findById.mockReturnValue(buildQuery({ billing: { rentNoticeDays: 30 } }));
  tenant.findById.mockReturnValue(buildQuery({ userId: "" }));
  lease.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

const post = (token: string, body: unknown) =>
  POST(
    buildRequest(`/api/v1/tenants/${TENANT_ID}/leases`, { method: "POST", token, body }),
    withParams(TENANT_ID),
  );

describe("a tenant's leases and rent changes (TEN-2)", () => {
  it("lists the active leases with the notice and the earliest month", async () => {
    signedIn(OWNER_ID, "admin");
    lease.find.mockReturnValue(buildQuery([leaseRow]));
    const res = await GET(
      buildRequest(`/api/v1/tenants/${TENANT_ID}/leases`, { token: signToken(OWNER_ID) }),
      withParams(TENANT_ID),
    );
    expect(res.status).toBe(200);
    const [row] = (await res.json()).data;
    expect(row).toMatchObject({ id: LEASE_ID, rent: 20_000, rentNoticeDays: 30 });
    expect(row.earliestPeriod).toMatch(/^\d{4}-\d{2}$/);
  });

  it("a lease that is not this tenant's is not found", async () => {
    signedIn(OWNER_ID, "admin");
    lease.findOne.mockReturnValue(buildQuery(null));
    const res = await post(signToken(OWNER_ID), {
      action: "change-rent",
      leaseId: LEASE_ID,
      amount: 22_000,
      effectivePeriod: "2099-01",
    });
    expect(res.status).toBe(404);
    expect(lease.updateOne).not.toHaveBeenCalled();
  });

  it("a custodian cannot change the rent", async () => {
    signedIn(CUSTODIAN_ID, "custodian");
    lease.findOne.mockReturnValue(buildQuery(leaseRow));
    const res = await post(signToken(CUSTODIAN_ID), {
      action: "change-rent",
      leaseId: LEASE_ID,
      amount: 22_000,
      effectivePeriod: "2099-01",
    });
    expect(res.status).toBe(403);
    expect(lease.updateOne).not.toHaveBeenCalled();
  });

  it("too soon: refused with the earliest month", async () => {
    signedIn(OWNER_ID, "admin");
    lease.findOne.mockReturnValue(buildQuery(leaseRow));
    const res = await post(signToken(OWNER_ID), {
      action: "change-rent",
      leaseId: LEASE_ID,
      amount: 22_000,
      effectivePeriod: "2020-01",
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.noticeDays).toBe(30);
    expect(body.earliestPeriod).toMatch(/^\d{4}-\d{2}$/);
  });

  it("the owner sets it", async () => {
    signedIn(OWNER_ID, "admin");
    lease.findOne.mockReturnValue(buildQuery(leaseRow));
    const res = await post(signToken(OWNER_ID), {
      action: "change-rent",
      leaseId: LEASE_ID,
      amount: 22_000,
      effectivePeriod: "2099-01",
    });
    expect(res.status).toBe(200);
    expect(lease.updateOne).toHaveBeenCalledWith(expect.objectContaining({ _id: LEASE_ID }), {
      $push: { rentChanges: expect.objectContaining({ toAmount: 22_000 }) },
    });
  });

  it("renews the term to a later date (TEN-3)", async () => {
    const next = `${new Date().getUTCFullYear() + 2}-01-31`;
    signedIn(OWNER_ID, "admin");
    lease.findOne.mockReturnValue(
      buildQuery({ ...leaseRow, endDate: new Date("2027-01-31T00:00:00.000Z") }),
    );
    const res = await post(signToken(OWNER_ID), {
      action: "set-term",
      leaseId: LEASE_ID,
      endDate: next,
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ endDate: `${next}T00:00:00.000Z` });
  });

  it("a malformed end date is refused before anything is read", async () => {
    signedIn(OWNER_ID, "admin");
    const res = await post(signToken(OWNER_ID), {
      action: "set-term",
      leaseId: LEASE_ID,
      endDate: { $gt: "" },
    });
    expect(res.status).toBe(400);
    expect(lease.updateOne).not.toHaveBeenCalled();
  });
});
