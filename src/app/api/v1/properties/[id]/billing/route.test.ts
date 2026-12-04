/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken, withParams } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/audit", () => ({ writeAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));

import { GET, PUT } from "@/app/api/v1/properties/[id]/billing/route";
import { DEFAULT_BILLING } from "@/lib/property-billing";

const { user, property, managementAssignment } = getModelStubs();
const OWNER_ID = makeObjectId("owner");
const CUSTODIAN_ID = makeObjectId("custodian");
const PROPERTY_ID = makeObjectId("p1");

const settings = {
  dueDay: 1,
  prorate: true,
  depositMonths: 2,
  noticeDays: 60,
  rentNoticeDays: 30,
  lateFee: { percent: 5, cap: 2_000, afterDays: 7 },
  waterRate: 150,
};

function signedIn(id: string, role: "admin" | "custodian", accessRole: "admin" | "custodian") {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: id, role })));
  managementAssignment.find.mockReturnValue(
    buildQuery([
      {
        principalUserId: id,
        accessRole,
        scopeType: "property",
        propertyId: PROPERTY_ID,
        permissions: ["invoice:read", "invoice:manage"],
        status: "active",
        startsAt: new Date("2026-01-01T00:00:00.000Z"),
        endsAt: null,
      },
    ]),
  );
}

beforeEach(() => {
  resetModelStubs();
  property.findById.mockReturnValue(buildQuery({ _id: PROPERTY_ID, ownerId: OWNER_ID }));
  property.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("property billing settings (decisions 2026-12-03)", () => {
  it("a property that never set them gets the defaults", async () => {
    signedIn(OWNER_ID, "admin", "admin");
    const res = await GET(
      buildRequest(`/api/v1/properties/${PROPERTY_ID}/billing`, { token: signToken(OWNER_ID) }),
      withParams(PROPERTY_ID),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(DEFAULT_BILLING);
  });

  it("the owner changes them", async () => {
    signedIn(OWNER_ID, "admin", "admin");
    const res = await PUT(
      buildRequest(`/api/v1/properties/${PROPERTY_ID}/billing`, {
        method: "PUT",
        token: signToken(OWNER_ID),
        body: settings,
      }),
      withParams(PROPERTY_ID),
    );
    expect(res.status).toBe(200);
    // Turning the late fee on dates it: only invoices due after it get one (INV-4).
    expect(property.updateOne).toHaveBeenCalledWith(
      { _id: PROPERTY_ID },
      { $set: { billing: { ...settings, lateFeeFrom: expect.any(Date) } } },
    );
  });

  it("keeps the date the late fee was turned on, and clears it when turned off", async () => {
    signedIn(OWNER_ID, "admin", "admin");
    const since = new Date("2026-06-01T00:00:00.000Z");
    property.findById.mockReturnValue(
      buildQuery({
        _id: PROPERTY_ID,
        ownerId: OWNER_ID,
        billing: { lateFee: { percent: 5, cap: 0, afterDays: 7 }, lateFeeFrom: since },
      }),
    );
    const put = (body: unknown) =>
      PUT(
        buildRequest(`/api/v1/properties/${PROPERTY_ID}/billing`, {
          method: "PUT",
          token: signToken(OWNER_ID),
          body,
        }),
        withParams(PROPERTY_ID),
      );
    await put(settings);
    expect(property.updateOne).toHaveBeenLastCalledWith(
      { _id: PROPERTY_ID },
      { $set: { billing: { ...settings, lateFeeFrom: since } } },
    );
    await put({ ...settings, lateFee: { percent: 0, cap: 0, afterDays: 7 } });
    expect(property.updateOne).toHaveBeenLastCalledWith(
      { _id: PROPERTY_ID },
      {
        $set: {
          billing: {
            ...settings,
            lateFee: { percent: 0, cap: 0, afterDays: 7 },
            lateFeeFrom: null,
          },
        },
      },
    );
  });

  it("a custodian can read but not change them", async () => {
    signedIn(CUSTODIAN_ID, "custodian", "custodian");
    const res = await PUT(
      buildRequest(`/api/v1/properties/${PROPERTY_ID}/billing`, {
        method: "PUT",
        token: signToken(CUSTODIAN_ID),
        body: settings,
      }),
      withParams(PROPERTY_ID),
    );
    expect(res.status).toBe(403);
    expect(property.updateOne).not.toHaveBeenCalled();
  });

  it("a due day after the 28th is refused", async () => {
    signedIn(OWNER_ID, "admin", "admin");
    const res = await PUT(
      buildRequest(`/api/v1/properties/${PROPERTY_ID}/billing`, {
        method: "PUT",
        token: signToken(OWNER_ID),
        body: { ...settings, dueDay: 31 },
      }),
      withParams(PROPERTY_ID),
    );
    expect(res.status).toBe(400);
  });
});
