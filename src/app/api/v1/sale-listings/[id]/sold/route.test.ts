/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest } from "@/test/utils/api-request";

const m = vi.hoisted(() => {
  const chain = (value: unknown) => {
    const q = {
      select: () => q,
      sort: () => q,
      limit: () => q,
      lean: () => Promise.resolve(value),
    };
    return q;
  };
  return {
    chain,
    actor: { userId: "owner-1", role: "admin" } as { userId: string; role: string },
    listing: { findById: vi.fn(), updateOne: vi.fn() },
    request: { updateMany: vi.fn() },
    commission: { create: vi.fn() },
    notify: vi.fn(),
    audit: vi.fn(),
  };
});

vi.mock("@/lib/broker-listing-access", () => ({
  listingActor: async () => m.actor,
  guardWrite: async () => null,
  requireVerifiedBroker: async () => null,
}));
vi.mock("@/models/SaleListing", () => ({
  SaleListing: m.listing,
  MIN_SALE_LISTING_PHOTOS: 3,
  SALE_LISTING_LIFETIME_DAYS: 60,
}));
vi.mock("@/models/SaleBrokerRequest", () => ({ SaleBrokerRequest: m.request }));
vi.mock("@/models/SaleCommission", () => ({ SaleCommission: m.commission }));
vi.mock("@/models/Property", () => ({ Property: {} }));
vi.mock("@/models/Unit", () => ({ Unit: {} }));
vi.mock("@/lib/sale-notify", () => ({ notifySaleCommission: m.notify }));
vi.mock("@/lib/audit-records", () => ({ recordAudit: m.audit }));

import { POST } from "@/app/api/v1/sale-listings/[id]/sold/route";

const ID = "64b000000000000000000001";
const listing = (over: Record<string, unknown> = {}) => ({
  _id: ID,
  ownerId: "owner-1",
  propertyId: "p1",
  unitId: "",
  title: "House in Karen",
  price: 20_000_000,
  photos: [],
  status: "approved",
  expiresAt: new Date(Date.now() + 86_400_000),
  broker: { userId: "broker-1", rateBps: 300, shareCode: "ks-x" },
  ...over,
});
const call = (body: unknown) =>
  POST(buildRequest(`/api/v1/sale-listings/${ID}/sold`, { method: "POST", body }), {
    params: Promise.resolve({ id: ID }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.actor = { userId: "owner-1", role: "admin" };
  m.listing.findById.mockImplementation(() => m.chain(listing()));
  m.listing.updateOne.mockResolvedValue({ modifiedCount: 1 });
  m.request.updateMany.mockResolvedValue({ modifiedCount: 0 });
  m.commission.create.mockResolvedValue({ _id: "c1" });
});

describe("POST /api/v1/sale-listings/[id]/sold", () => {
  it("records the broker's commission as rate × final price when their buyer bought it", async () => {
    const res = await call({ finalPrice: 18_000_000, viaBroker: true });
    expect(res.status).toBe(200);
    expect(m.commission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        brokerUserId: "broker-1",
        finalPrice: 18_000_000,
        rateBps: 300,
        amount: 540_000,
      }),
    );
    expect(m.notify).toHaveBeenCalledWith(
      expect.objectContaining({ event: "owed", amount: 540_000 }),
    );
    const set = m.listing.updateOne.mock.calls[0][1].$set;
    expect(set.status).toBe("sold");
    expect(set.sold).toMatchObject({
      finalPrice: 18_000_000,
      viaBroker: true,
      brokerUserId: "broker-1",
    });
  });

  it("records no commission when the buyer didn't come through the broker", async () => {
    await call({ finalPrice: 18_000_000, viaBroker: false });
    expect(m.commission.create).not.toHaveBeenCalled();
    expect(m.listing.updateOne.mock.calls[0][1].$set.sold.viaBroker).toBe(false);
  });

  it("ignores 'via broker' when the home has no broker", async () => {
    m.listing.findById.mockImplementation(() => m.chain(listing({ broker: { userId: "" } })));
    await call({ finalPrice: 18_000_000, viaBroker: true });
    expect(m.commission.create).not.toHaveBeenCalled();
  });

  it("only a home on the Marketplace can be marked sold", async () => {
    m.listing.findById.mockImplementation(() => m.chain(listing({ status: "draft" })));
    expect((await call({ finalPrice: 1, viaBroker: false })).status).toBe(409);
  });

  it("another owner gets a 404; a broker gets a 403", async () => {
    m.actor = { userId: "owner-2", role: "admin" };
    expect((await call({ finalPrice: 1, viaBroker: false })).status).toBe(404);
    m.actor = { userId: "broker-1", role: "broker" };
    expect((await call({ finalPrice: 1, viaBroker: false })).status).toBe(403);
  });

  it("rejects a missing final price", async () => {
    expect((await call({ viaBroker: true })).status).toBe(400);
  });
});
