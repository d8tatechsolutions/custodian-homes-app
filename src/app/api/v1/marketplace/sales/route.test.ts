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
    enabled: true,
    sale: { find: vi.fn() },
    broker: { find: vi.fn() },
    profile: { find: vi.fn() },
    names: vi.fn(),
  };
});

vi.mock("@/lib/feature-flags", () => ({ isBrokerBidsEnabled: () => m.enabled }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => null }));
vi.mock("@/models/SaleListing", () => ({ SaleListing: m.sale }));
vi.mock("@/models/BrokerListing", () => ({ BrokerListing: m.broker }));
vi.mock("@/models/BrokerProfile", () => ({ BrokerProfile: m.profile }));
vi.mock("@/lib/sale-public", () => ({ brokerNamesFor: m.names }));

import { GET } from "@/app/api/v1/marketplace/sales/route";

beforeEach(() => {
  vi.clearAllMocks();
  m.enabled = true;
  m.sale.find.mockImplementation(() =>
    m.chain([
      {
        _id: "s1",
        ownerId: "owner-secret",
        propertyId: "p1",
        unitId: "",
        title: "Owner house",
        county: "Nairobi",
        area: "Karen",
        price: 20_000_000,
        photos: [{ url: "https://utfs.io/f/a.jpg" }],
        status: "approved",
        approvedAt: new Date("2026-12-01"),
        broker: { userId: "broker-1", rateBps: 300, shareCode: "ks-secret" },
      },
    ]),
  );
  m.broker.find.mockImplementation(() =>
    m.chain([
      {
        _id: "b1",
        brokerUserId: "broker-2",
        purpose: "sale",
        title: "Broker plot",
        county: "Kiambu",
        area: "Ruiru",
        price: 5_000_000,
        photos: [],
        approvedAt: new Date("2026-12-02"),
        ownerContact: { phone: "+254700000000" },
      },
    ]),
  );
  m.profile.find.mockImplementation(() =>
    m.chain([{ userId: "broker-2", agencyName: "Plots Ltd" }]),
  );
  m.names.mockResolvedValue(new Map([["broker-1", "Acme Realty"]]));
});

describe("GET /api/v1/marketplace/sales", () => {
  it("lists owners' and brokers' homes for sale together, newest first, without private details", async () => {
    const res = await GET(buildRequest("/api/v1/marketplace/sales"));
    const { data } = await res.json();
    expect(data.map((c: { id: string }) => c.id)).toEqual(["b1", "s1"]);
    expect(data[1]).toMatchObject({
      source: "owner",
      href: "/marketplace/sale/s1",
      listedBy: "Acme Realty",
    });
    expect(data[0]).toMatchObject({
      source: "broker",
      href: "/marketplace/broker/b1",
      listedBy: "Plots Ltd",
    });
    const text = JSON.stringify(data);
    for (const secret of ["owner-secret", "ks-secret", "+254700000000"])
      expect(text).not.toContain(secret);
    // Only broker sale listings, never their rentals.
    expect(m.broker.find.mock.calls[0][0].purpose).toBe("sale");
  });

  it("escapes the search text", async () => {
    await GET(buildRequest("/api/v1/marketplace/sales", { query: { search: "a.*" } }));
    const filter = m.sale.find.mock.calls[0][0];
    expect(filter.$or[0].title.source).toBe("a\\.\\*");
  });

  it("is empty while the release is off", async () => {
    m.enabled = false;
    const { data } = await (await GET(buildRequest("/api/v1/marketplace/sales"))).json();
    expect(data).toEqual([]);
    expect(m.sale.find).not.toHaveBeenCalled();
  });
});
