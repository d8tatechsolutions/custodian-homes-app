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
vi.mock("@/lib/audit", () => ({
  writeAuditEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/CommissionAgreement", () => ({
  CommissionAgreement: getModelStubs().commissionAgreement,
}));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
const scopeMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/permissions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/permissions")>()),
  getAdminAssignmentScope: scopeMock,
}));

import { GET, POST } from "@/app/api/v1/brokers/agreements/route";

const { user, commissionAgreement, property } = getModelStubs();
const ADMIN_ID = makeObjectId("admin");
const BROKER_ID = makeObjectId("broker");
const PROPERTY_ID = makeObjectId("property");

describe("/api/v1/brokers/agreements", () => {
  beforeEach(() => {
    resetModelStubs();
    property.find.mockReturnValue(buildQuery([]));
  });

  describe("GET", () => {
    it("returns 401 when unauthenticated", async () => {
      const res = await GET(buildRequest("/api/v1/brokers/agreements"));
      expect(res.status).toBe(401);
    });

    it("restricts broker to their own agreements", async () => {
      user.findById.mockReturnValue(buildQuery(makeUser({ _id: BROKER_ID, role: "broker" })));
      commissionAgreement.find.mockReturnValue(
        buildQuery([
          {
            _id: "agr-1",
            brokerId: BROKER_ID,
            basis: "first_month_rent",
            status: "active",
          },
        ]),
      );

      const res = await GET(
        buildRequest("/api/v1/brokers/agreements", { token: signToken(BROKER_ID) }),
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.agreements).toHaveLength(1);
      expect(commissionAgreement.find).toHaveBeenCalledWith(
        expect.objectContaining({ brokerId: BROKER_ID }),
      );
    });

    it("refuses roles that hold no agreements (tenant, caretaker, custodian)", async () => {
      for (const role of ["tenant", "caretaker", "custodian"] as const) {
        const id = makeObjectId(role);
        user.findById.mockReturnValue(buildQuery(makeUser({ _id: id, role })));
        const res = await GET(
          buildRequest("/api/v1/brokers/agreements", { token: signToken(id, { role }) }),
        );
        expect(res.status).toBe(403);
      }
      expect(commissionAgreement.find).not.toHaveBeenCalled();
    });

    it("limits an owner to agreements on properties they own or manage", async () => {
      user.findById.mockReturnValue(buildQuery(makeUser({ _id: ADMIN_ID, role: "admin" })));
      property.find.mockReturnValue(buildQuery([{ _id: PROPERTY_ID }]));
      scopeMock.mockResolvedValue({ propertyScopeIds: ["managed-1"], assignedUnitIds: [] });
      commissionAgreement.find.mockReturnValue(buildQuery([]));

      const res = await GET(
        buildRequest("/api/v1/brokers/agreements", {
          token: signToken(ADMIN_ID, { role: "admin" }),
        }),
      );
      expect(res.status).toBe(200);
      expect(commissionAgreement.find).toHaveBeenCalledWith({
        propertyId: { $in: [PROPERTY_ID, "managed-1"] },
      });

      // Asking for someone else's property returns nothing.
      commissionAgreement.find.mockClear();
      const other = await GET(
        buildRequest("/api/v1/brokers/agreements?propertyId=elsewhere", {
          token: signToken(ADMIN_ID, { role: "admin" }),
        }),
      );
      expect((await other.json()).agreements).toEqual([]);
      expect(commissionAgreement.find).not.toHaveBeenCalled();
    });
  });

  describe("POST", () => {
    it("creates agreement for system-admin", async () => {
      user.findById.mockReturnValue(buildQuery(makeUser({ _id: ADMIN_ID, role: "system-admin" })));
      commissionAgreement.create.mockResolvedValue({ _id: "agr-1" });
      commissionAgreement.findById.mockReturnValue(
        buildQuery({
          _id: "agr-1",
          brokerId: BROKER_ID,
          scopeType: "property",
          scopeId: PROPERTY_ID,
          basis: "first_month_rent",
          status: "draft",
        }),
      );

      const res = await POST(
        buildRequest("/api/v1/brokers/agreements", {
          method: "POST",
          token: signToken(ADMIN_ID),
          body: {
            brokerId: BROKER_ID,
            scopeType: "property",
            scopeId: PROPERTY_ID,
            propertyId: PROPERTY_ID,
            basis: "first_month_rent",
          },
        }),
      );

      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.agreement.status).toBe("draft");
    });
  });
});
