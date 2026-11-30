/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/permissions";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/auth-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth-scope")>();
  const { authenticate } = await import("@/lib/permissions");
  return { ...actual, authenticateSession: async (request: Request) => authenticate(request) };
});
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/PropertyClaim", () => ({ PropertyClaim: getModelStubs().propertyClaim }));

import { GET } from "@/app/api/v1/admin/property-claims/route";

const { user, property, propertyClaim } = getModelStubs();
const SYSADMIN = makeObjectId("sysadmin");
const OWNER = makeObjectId("owner");
const CLAIMANT = makeObjectId("claimant");
const PROPERTY = makeObjectId("property");

const CLAIM = {
  _id: "claim-1",
  propertyId: PROPERTY,
  claimantUserId: CLAIMANT,
  evidence: "Title deed 123",
  status: "pending",
  createdAt: new Date("2026-11-30T00:00:00Z"),
};

beforeEach(() => {
  resetModelStubs();
  propertyClaim.find.mockReturnValue(buildQuery([CLAIM]));
  property.find.mockReturnValue(
    buildQuery([{ _id: PROPERTY, title: "Sunset Villa", location: "Nairobi", ownerId: OWNER }]),
  );
});

function asUser(id: string, role: Role) {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: id, role })));
  user.find.mockReturnValue(
    buildQuery([
      { _id: CLAIMANT, name: "Claire Claimant", email: "claire@example.com" },
      { _id: OWNER, name: "Olive Owner" },
    ]),
  );
  return signToken(id, { role });
}

describe("GET /api/v1/admin/property-claims", () => {
  it("401 signed out", async () => {
    expect((await GET(buildRequest("/api/v1/admin/property-claims"))).status).toBe(401);
  });

  it("403 for a tenant", async () => {
    const token = asUser(makeObjectId("tenant"), "tenant");
    const res = await GET(buildRequest("/api/v1/admin/property-claims", { token }));
    expect(res.status).toBe(403);
  });

  it("gives the system admin every claim with the property, claimant and current owner", async () => {
    const token = asUser(SYSADMIN, "system-admin");
    const res = await GET(buildRequest("/api/v1/admin/property-claims?status=pending", { token }));
    expect(res.status).toBe(200);
    expect(propertyClaim.find).toHaveBeenCalledWith({ status: "pending" });
    const [row] = (await res.json()).data;
    expect(row).toMatchObject({
      id: "claim-1",
      propertyTitle: "Sunset Villa",
      claimantName: "Claire Claimant",
      claimantEmail: "claire@example.com",
      currentOwnerName: "Olive Owner",
      status: "pending",
    });
  });

  it("limits an owner to their own claims and hides other people's details", async () => {
    const token = asUser(CLAIMANT, "admin");
    const res = await GET(
      buildRequest(`/api/v1/admin/property-claims?propertyId=${PROPERTY}`, { token }),
    );
    expect(res.status).toBe(200);
    expect(propertyClaim.find).toHaveBeenCalledWith({
      claimantUserId: CLAIMANT,
      propertyId: PROPERTY,
    });
    const [row] = (await res.json()).data;
    expect(row.claimantEmail).toBeUndefined();
    expect(row.currentOwnerName).toBeUndefined();
  });

  it("400 for an unknown status or a bad property id", async () => {
    const token = asUser(SYSADMIN, "system-admin");
    expect(
      (await GET(buildRequest("/api/v1/admin/property-claims?status=bogus", { token }))).status,
    ).toBe(400);
    expect(
      (await GET(buildRequest("/api/v1/admin/property-claims?propertyId=nope", { token }))).status,
    ).toBe(400);
  });
});
