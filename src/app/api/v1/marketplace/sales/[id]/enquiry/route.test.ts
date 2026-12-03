/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest } from "@/test/utils/api-request";

const m = vi.hoisted(() => ({
  listing: {} as Record<string, unknown>,
  findById: vi.fn(),
  create: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@/lib/feature-flags", () => ({ isBrokerBidsEnabled: () => true }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => null, checkSameOrigin: () => null }));
vi.mock("@/lib/durable-rate-limit", () => ({ durableRateLimit: async () => null }));
vi.mock("@/models/SaleListing", () => ({ SaleListing: { findById: m.findById } }));
vi.mock("@/models/SaleEnquiry", () => ({ SaleEnquiry: { create: m.create } }));
vi.mock("@/lib/sale-notify", () => ({ notifySaleEnquiry: m.notify }));

import { POST } from "@/app/api/v1/marketplace/sales/[id]/enquiry/route";

const ID = "64b000000000000000000001";
const call = (body: unknown) =>
  POST(buildRequest(`/api/v1/marketplace/sales/${ID}/enquiry`, { method: "POST", body }), {
    params: Promise.resolve({ id: ID }),
  });
const buyer = { name: "Jane Buyer", phone: "+254712345678", message: "Is it still for sale?" };

beforeEach(() => {
  vi.clearAllMocks();
  m.listing = {
    ownerId: "owner-1",
    title: "House in Karen",
    status: "approved",
    expiresAt: new Date(Date.now() + 86_400_000),
    broker: { userId: "broker-1", shareCode: "ks-abc" },
  };
  m.findById.mockImplementation(() => ({
    select: () => ({ lean: () => Promise.resolve(m.listing) }),
  }));
  m.create.mockResolvedValue({ _id: "e1" });
});

describe("POST /api/v1/marketplace/sales/[id]/enquiry", () => {
  it("reaches the owner; credits the broker only through their share link", async () => {
    expect((await call(buyer)).status).toBe(201);
    expect(m.create.mock.calls[0][0]).toMatchObject({ ownerId: "owner-1", brokerUserId: "" });
    expect(m.notify).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: "owner-1", brokerUserId: "" }),
    );

    await call({ ...buyer, ref: "ks-abc" });
    expect(m.create.mock.calls[1][0].brokerUserId).toBe("broker-1");

    await call({ ...buyer, ref: "ks-wrong" });
    expect(m.create.mock.calls[2][0].brokerUserId).toBe("");
  });

  it("is refused for a home that is no longer for sale", async () => {
    m.listing.status = "sold";
    expect((await call(buyer)).status).toBe(404);
    expect(m.create).not.toHaveBeenCalled();
  });

  it("needs a phone with its country code", async () => {
    expect((await call({ ...buyer, phone: "0712" })).status).toBe(400);
  });

  it("quietly drops bots that fill the hidden field", async () => {
    expect((await call({ ...buyer, website: "spam" })).status).toBe(201);
    expect(m.create).not.toHaveBeenCalled();
  });
});
