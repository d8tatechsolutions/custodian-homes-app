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

const oneBroker = vi.hoisted(() => ({ conflict: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/unit-broker", () => ({ conflictingBrokerAuthorization: oneBroker.conflict }));
vi.mock("@/models/Unit", () => ({
  Unit: {
    findById: () => ({ select: () => ({ lean: async () => ({ blockId: "block-1" }) }) }),
    find: () => ({ select: () => ({ lean: async () => [] }) }),
  },
}));
vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/audit", () => ({
  writeAuditEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/BrokerProfile", () => ({
  BrokerProfile: getModelStubs().brokerProfile,
}));
vi.mock("@/models/BrokerAuthorization", () => ({
  BrokerAuthorization: getModelStubs().brokerAuthorization,
}));
// Lists carry the property title (lib/broker-view-scope withPropertyTitles).
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));

import { GET, POST } from "@/app/api/v1/brokers/authorizations/route";

const { user, brokerProfile, brokerAuthorization } = getModelStubs();
const ADMIN_ID = makeObjectId("admin");
const BROKER_ID = makeObjectId("broker");
const PROPERTY_ID = makeObjectId("property");

describe("/api/v1/brokers/authorizations", () => {
  beforeEach(() => {
    resetModelStubs();
    getModelStubs().property.find.mockReturnValue(buildQuery([]));
  });

  describe("GET", () => {
    it("returns 401 when unauthenticated", async () => {
      const res = await GET(buildRequest("/api/v1/brokers/authorizations"));
      expect(res.status).toBe(401);
    });

    it("restricts broker to their own authorizations", async () => {
      user.findById.mockReturnValue(buildQuery(makeUser({ _id: BROKER_ID, role: "broker" })));
      brokerAuthorization.find.mockReturnValue(
        buildQuery([
          {
            _id: "auth-1",
            brokerId: BROKER_ID,
            propertyId: PROPERTY_ID,
            status: "active",
          },
        ]),
      );

      const res = await GET(
        buildRequest("/api/v1/brokers/authorizations", { token: signToken(BROKER_ID) }),
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.authorizations).toHaveLength(1);
      expect(brokerAuthorization.find).toHaveBeenCalledWith(
        expect.objectContaining({ brokerId: BROKER_ID }),
      );
    });

    it("shows the property name, not its id", async () => {
      user.findById.mockReturnValue(buildQuery(makeUser({ _id: BROKER_ID, role: "broker" })));
      brokerAuthorization.find.mockReturnValue(
        buildQuery([
          { _id: "auth-1", brokerId: BROKER_ID, propertyId: PROPERTY_ID, status: "active" },
        ]),
      );
      getModelStubs().property.find.mockReturnValue(
        buildQuery([{ _id: PROPERTY_ID, title: "Sunset Villa" }]),
      );

      const res = await GET(
        buildRequest("/api/v1/brokers/authorizations", { token: signToken(BROKER_ID) }),
      );
      expect((await res.json()).authorizations[0].propertyTitle).toBe("Sunset Villa");
    });
  });

  describe("POST", () => {
    it("returns 403 when user is broker or tenant", async () => {
      user.findById.mockReturnValue(buildQuery(makeUser({ _id: BROKER_ID, role: "broker" })));
      const res = await POST(
        buildRequest("/api/v1/brokers/authorizations", {
          method: "POST",
          token: signToken(BROKER_ID),
          body: {
            brokerId: BROKER_ID,
            scopeType: "property",
            scopeId: PROPERTY_ID,
            propertyId: PROPERTY_ID,
          },
        }),
      );
      expect(res.status).toBe(403);
    });

    it("creates authorization for system-admin", async () => {
      user.findById.mockReturnValue(buildQuery(makeUser({ _id: ADMIN_ID, role: "system-admin" })));
      brokerProfile.findOne.mockReturnValue(buildQuery({ status: "verified" }));
      brokerAuthorization.findOne.mockReturnValue(buildQuery(null));
      brokerAuthorization.create.mockResolvedValue({ _id: "auth-1" });
      brokerAuthorization.findById.mockReturnValue(
        buildQuery({
          _id: "auth-1",
          brokerId: BROKER_ID,
          scopeType: "property",
          scopeId: PROPERTY_ID,
          status: "active",
        }),
      );

      const res = await POST(
        buildRequest("/api/v1/brokers/authorizations", {
          method: "POST",
          token: signToken(ADMIN_ID),
          body: {
            brokerId: BROKER_ID,
            scopeType: "property",
            scopeId: PROPERTY_ID,
            propertyId: PROPERTY_ID,
          },
        }),
      );

      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.authorization.status).toBe("active");
    });
  });
});
