/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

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
    listing: { findById: vi.fn(), updateOne: vi.fn() },
    request: {
      create: vi.fn(),
      findById: vi.fn(),
      find: vi.fn(),
      updateOne: vi.fn(),
      updateMany: vi.fn(),
    },
    notify: vi.fn(),
    audit: vi.fn(),
  };
});

vi.mock("@/models/SaleListing", () => ({ SaleListing: m.listing }));
vi.mock("@/models/SaleBrokerRequest", () => ({
  SaleBrokerRequest: m.request,
  OPEN_SALE_REQUEST_STATUSES: ["pending", "countered"],
  SALE_REQUEST_LIFETIME_DAYS: 14,
}));
vi.mock("@/models/BrokerProfile", () => ({
  BrokerProfile: { findOne: () => m.chain({ agencyName: "Acme" }) },
}));
vi.mock("@/models/User", () => ({ User: { findById: () => m.chain({ name: "Ann" }) } }));
vi.mock("@/lib/sale-notify", () => ({ notifySaleRequestEvent: m.notify }));
vi.mock("@/lib/audit-records", () => ({ recordAudit: m.audit }));

import {
  ANOTHER_SALE_BROKER,
  brokerRespond,
  ownerRespond,
  placeSaleRequest,
} from "@/lib/sale-requests";

const LISTING = "64b000000000000000000001";
const REQUEST = "64b000000000000000000002";
const OTHER = "64b000000000000000000003";

const live = (over: Record<string, unknown> = {}) => ({
  _id: LISTING,
  ownerId: "owner-1",
  propertyId: "p1",
  unitId: "",
  title: "House in Karen",
  status: "approved",
  expiresAt: new Date(Date.now() + 86_400_000),
  broker: { userId: "" },
  ...over,
});

const pending = (over: Record<string, unknown> = {}) => ({
  _id: REQUEST,
  saleListingId: LISTING,
  ownerId: "owner-1",
  brokerUserId: "broker-1",
  offers: [{ by: "broker", byUserId: "broker-1", rateBps: 300 }],
  status: "pending",
  expiresAt: new Date(Date.now() + 86_400_000),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.listing.findById.mockImplementation(() => m.chain(live()));
  m.listing.updateOne.mockResolvedValue({ modifiedCount: 1 });
  m.request.findById.mockImplementation(() => m.chain(pending()));
  m.request.find.mockImplementation(() => m.chain([]));
  m.request.updateOne.mockResolvedValue({ modifiedCount: 1 });
  m.request.updateMany.mockResolvedValue({ modifiedCount: 0 });
  m.request.create.mockImplementation(async (d: unknown) => ({
    toObject: () => ({ _id: REQUEST, ...(d as object) }),
  }));
});

describe("placeSaleRequest", () => {
  it("records the broker's proposed rate and tells the owner", async () => {
    const doc = await placeSaleRequest({
      brokerUserId: "broker-1",
      saleListingId: LISTING,
      rateBps: 300,
    });
    expect(doc.ownerId).toBe("owner-1");
    expect(m.request.create.mock.calls[0][0].offers[0].rateBps).toBe(300);
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ event: "placed" }));
  });

  it("refuses when another broker is already selling the home (one broker per home)", async () => {
    m.listing.findById.mockImplementation(() => m.chain(live({ broker: { userId: "broker-9" } })));
    await expect(
      placeSaleRequest({ brokerUserId: "broker-1", saleListingId: LISTING, rateBps: 300 }),
    ).rejects.toThrow(ANOTHER_SALE_BROKER);
  });

  it("refuses a home that isn't on the Marketplace", async () => {
    m.listing.findById.mockImplementation(() => m.chain(live({ status: "submitted" })));
    await expect(
      placeSaleRequest({ brokerUserId: "broker-1", saleListingId: LISTING, rateBps: 300 }),
    ).rejects.toThrow("This home is not on the Marketplace now");
  });

  it("turns a duplicate open request into a clear message", async () => {
    m.request.create.mockRejectedValue(Object.assign(new Error("dup"), { code: 11000 }));
    await expect(
      placeSaleRequest({ brokerUserId: "broker-1", saleListingId: LISTING, rateBps: 300 }),
    ).rejects.toThrow("You already have a request open for this home");
  });
});

describe("ownerRespond", () => {
  it("accepting makes the broker the one broker, only while none is set, and closes the others", async () => {
    m.request.find.mockImplementation(() =>
      m.chain([pending({ _id: OTHER, brokerUserId: "broker-2" })]),
    );
    await ownerRespond(REQUEST, "owner-1", { action: "accept" });
    const [filter, update] = m.listing.updateOne.mock.calls[0];
    expect(filter["broker.userId"]).toBe("");
    expect(update.$set.broker.userId).toBe("broker-1");
    expect(update.$set.broker.rateBps).toBe(300);
    expect(update.$set.broker.shareCode).toMatch(/^ks-[0-9a-f]{12}$/);
    expect(m.request.updateMany).toHaveBeenCalledWith(
      { _id: { $in: [OTHER] } },
      expect.objectContaining({ $set: expect.objectContaining({ status: "rejected" }) }),
    );
  });

  it("accepting fails cleanly when another broker won first", async () => {
    m.listing.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(ownerRespond(REQUEST, "owner-1", { action: "accept" })).rejects.toThrow(
      ANOTHER_SALE_BROKER,
    );
    expect(m.request.updateOne).not.toHaveBeenCalled();
  });

  it("only the home's owner may answer", async () => {
    await expect(ownerRespond(REQUEST, "owner-2", { action: "accept" })).rejects.toThrow(
      "Request not found",
    );
  });

  it("a counter adds the owner's rate and waits for the broker", async () => {
    await ownerRespond(REQUEST, "owner-1", { action: "counter", rateBps: 250 });
    const update = m.request.updateOne.mock.calls[0][1];
    expect(update.$set.status).toBe("countered");
    expect(update.$push.offers).toMatchObject({ by: "owner", rateBps: 250 });
  });
});

describe("brokerRespond", () => {
  it("accepting the owner's counter appoints the broker at the counter rate", async () => {
    m.request.findById.mockImplementation(() =>
      m.chain(
        pending({
          status: "countered",
          offers: [
            { by: "broker", byUserId: "broker-1", rateBps: 300 },
            { by: "owner", byUserId: "owner-1", rateBps: 250 },
          ],
        }),
      ),
    );
    await brokerRespond(REQUEST, "broker-1", "accept");
    expect(m.listing.updateOne.mock.calls[0][1].$set.broker.rateBps).toBe(250);
  });

  it("can't accept when there is no counter", async () => {
    await expect(brokerRespond(REQUEST, "broker-1", "accept")).rejects.toThrow(
      "There is no counter-offer to answer",
    );
  });

  it("another broker can't touch the request", async () => {
    await expect(brokerRespond(REQUEST, "broker-2", "withdraw")).rejects.toThrow(
      "Request not found",
    );
  });
});
