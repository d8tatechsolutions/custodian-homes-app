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
    property: { findOne: vi.fn(), find: vi.fn() },
    unit: { findOne: vi.fn(), find: vi.fn() },
    listing: { exists: vi.fn(), create: vi.fn(), find: vi.fn() },
    audit: vi.fn(),
  };
});

vi.mock("@/lib/broker-listing-access", () => ({
  listingActor: async () => m.actor,
  guardWrite: async () => null,
  requireVerifiedBroker: async () => null,
}));
vi.mock("@/models/Property", () => ({ Property: m.property }));
vi.mock("@/models/Unit", () => ({ Unit: m.unit }));
vi.mock("@/models/SaleListing", () => ({
  SaleListing: m.listing,
  MIN_SALE_LISTING_PHOTOS: 3,
  SALE_LISTING_LIFETIME_DAYS: 60,
}));
vi.mock("@/lib/audit-records", () => ({ recordAudit: m.audit }));
vi.mock("@/lib/sale-requests", () => ({ brokerDisplayName: async () => "Acme" }));

import { POST } from "@/app/api/v1/sale-listings/route";

const PROPERTY = "64b000000000000000000011";
const UNIT = "64b000000000000000000012";
const body = {
  propertyId: PROPERTY,
  title: "Four-bedroom house",
  county: "Nairobi",
  area: "Karen",
  price: 25_000_000,
  photos: [{ url: "https://utfs.io/f/a.jpg" }],
};
const call = (b: unknown) =>
  POST(buildRequest("/api/v1/sale-listings", { method: "POST", body: b }));

beforeEach(() => {
  vi.clearAllMocks();
  m.actor = { userId: "owner-1", role: "admin" };
  m.property.findOne.mockImplementation(() => m.chain({ _id: PROPERTY, title: "Karen Villas" }));
  m.unit.findOne.mockImplementation(() => m.chain({ _id: UNIT, name: "A1" }));
  m.listing.exists.mockResolvedValue(null);
  m.listing.create.mockImplementation(async (d: object) => ({
    _id: "s1",
    toObject: () => ({ _id: "s1", status: "draft", ...d }),
  }));
});

describe("POST /api/v1/sale-listings", () => {
  it("creates a draft for a property the owner owns", async () => {
    const res = await call(body);
    expect(res.status).toBe(201);
    expect(m.property.findOne).toHaveBeenCalledWith({
      _id: PROPERTY,
      ownerId: "owner-1",
      deletedAt: null,
    });
    expect(m.listing.create.mock.calls[0][0]).toMatchObject({
      ownerId: "owner-1",
      unitId: "",
      price: 25_000_000,
    });
  });

  it("can sell one unit of the property", async () => {
    await call({ ...body, unitId: UNIT });
    expect(m.unit.findOne).toHaveBeenCalledWith({
      _id: UNIT,
      propertyId: PROPERTY,
      deletedAt: null,
    });
    expect(m.listing.create.mock.calls[0][0].unitId).toBe(UNIT);
  });

  it("refuses a property the owner doesn't own", async () => {
    m.property.findOne.mockImplementation(() => m.chain(null));
    expect((await call(body)).status).toBe(404);
    expect(m.listing.create).not.toHaveBeenCalled();
  });

  it("one open sale listing per home", async () => {
    m.listing.exists.mockResolvedValue({ _id: "old" });
    expect((await call(body)).status).toBe(409);
  });

  it("only owners sell homes", async () => {
    m.actor = { userId: "c1", role: "custodian" };
    expect((await call(body)).status).toBe(403);
  });

  it("refuses photos from outside the upload host", async () => {
    expect((await call({ ...body, photos: [{ url: "https://evil.example/x.jpg" }] })).status).toBe(
      400,
    );
  });
});
