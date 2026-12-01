/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));

import { GET } from "@/app/api/v1/users/me/homes/route";

const { user, property, unit, managementAssignment } = getModelStubs();
const USER_ID = makeObjectId("homes-user");
const OWN = makeObjectId("homes-own");
const MANAGED = makeObjectId("homes-managed");
const LIVED = makeObjectId("homes-lived");

describe("GET /api/v1/users/me/homes", () => {
  beforeEach(() => resetModelStubs());

  it("401 when signed out", async () => {
    const response = await GET(buildRequest("/api/v1/users/me/homes"));
    expect(response.status).toBe(401);
  });

  it("lists owned, managed and lived-in homes, never cached", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: USER_ID, role: "custodian" })));
    property.find.mockReturnValue(buildQuery([{ _id: OWN }]));
    managementAssignment.find.mockReturnValue(
      // Their own property's assignment counts as owned, not managed.
      buildQuery([{ propertyId: MANAGED }, { propertyId: OWN }]),
    );
    unit.find.mockReturnValue(buildQuery([{ propertyId: LIVED }, { propertyId: LIVED }]));

    const token = signToken(USER_ID, { role: "custodian" });
    const response = await GET(buildRequest("/api/v1/users/me/homes", { token }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await response.json()).data).toEqual({
      owned: [OWN],
      managed: [MANAGED],
      livedIn: [LIVED],
    });
    // Queries are scoped to the signed-in person only.
    expect(property.find).toHaveBeenCalledWith({ ownerId: USER_ID, deletedAt: null });
    expect(unit.find).toHaveBeenCalledWith({ tenantId: USER_ID, deletedAt: null });
  });
});
