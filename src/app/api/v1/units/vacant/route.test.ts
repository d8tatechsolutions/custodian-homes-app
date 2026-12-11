/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest } from "@/test/utils/api-request";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));

import { GET } from "@/app/api/v1/units/vacant/route";
import { clearMemoryCache } from "@/lib/memory-cache";

const { property, unit } = getModelStubs();
const P1 = makeObjectId("vacant-p1");
const BLOCK = makeObjectId("vacant-block");
const FLOOR = makeObjectId("vacant-floor");

const building = {
  _id: P1,
  title: "Kwa Derango",
  location: "Kitisuru, Nairobi",
  type: "apartment",
  price: 25000,
  images: ["https://utfs.io/f/a.jpg"],
  purpose: "residential",
  ownerId: "secret-owner",
  blocks: [
    {
      _id: BLOCK,
      rentOverride: 30000,
      floors: [{ _id: FLOOR, rentOverride: 40000, purpose: "commercial" }],
    },
  ],
};

const units = [
  // Own rent wins.
  { _id: "u1", propertyId: P1, name: "1A", rent: 18000, beds: 1, baths: 1, tenantId: ["t1"] },
  // Floor override (and the floor's use).
  { _id: "u2", propertyId: P1, name: "GA", blockId: BLOCK, floorId: FLOOR, rent: null, beds: 0 },
  // Block override.
  { _id: "u3", propertyId: P1, name: "2A", blockId: BLOCK, rent: null, beds: 3, baths: 2 },
  // Property price.
  { _id: "u4", propertyId: P1, name: "3A", rent: null, beds: 2 },
];

describe("GET /api/v1/units/vacant", () => {
  beforeEach(() => {
    resetModelStubs();
    clearMemoryCache();
    property.find.mockReturnValue(buildQuery([building]));
    unit.find.mockReturnValue(buildQuery(units));
    unit.countDocuments.mockResolvedValue(units.length);
  });

  it("lists vacant units of published buildings with their real rent, cached and public-safe", async () => {
    const res = await GET(buildRequest("/api/v1/units/vacant"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage");
    const body = await res.json();
    expect(body.total).toBe(4);
    expect(body.units.map((u: { name: string; rent: number }) => [u.name, u.rent])).toEqual([
      ["1A", 18000],
      ["GA", 40000],
      ["2A", 30000],
      ["3A", 25000],
    ]);
    expect(body.units[1].purpose).toBe("commercial");
    expect(body.units[0].property).toEqual({
      id: P1,
      title: "Kwa Derango",
      location: "Kitisuru, Nairobi",
      type: "apartment",
      image: "https://utfs.io/f/a.jpg",
    });
    // Nothing about owners or tenants.
    const text = JSON.stringify(body);
    expect(text).not.toContain("secret-owner");
    expect(text).not.toContain("tenantId");
    // Only published, available buildings and vacant, live units are read.
    expect(property.find).toHaveBeenCalledWith({ status: "available", published: true });
    expect(unit.find.mock.calls[0][0]).toMatchObject({ status: "available", deletedAt: null });
  });

  it("filters by max rent after resolving overrides, and pages the result", async () => {
    const res = await GET(
      buildRequest("/api/v1/units/vacant", { query: { maxRent: "26000", limit: "1" } }),
    );
    const body = await res.json();
    expect(body.total).toBe(2);
    expect(body.totalPages).toBe(2);
    expect(body.units.map((u: { name: string }) => u.name)).toEqual(["1A"]);
  });

  it("passes bedrooms, type and search to the database, escaping the search text", async () => {
    await GET(
      buildRequest("/api/v1/units/vacant", {
        query: { beds: "2", type: "apartment", search: "Kwa (Derango" },
      }),
    );
    expect(property.find).toHaveBeenCalledWith({
      status: "available",
      published: true,
      type: "apartment",
    });
    const filter = unit.find.mock.calls[0][0];
    expect(filter.beds).toEqual({ $gte: 2 });
    expect(filter.$or[1].name.$regex.source).toBe("Kwa \\(Derango");
  });

  it("filters by type of home, kitchen and balcony, ignoring unknown values", async () => {
    await GET(
      buildRequest("/api/v1/units/vacant", {
        query: { layout: "2br", kitchen: "open", balcony: "1" },
      }),
    );
    const filter = unit.find.mock.calls[0][0];
    expect(filter.layout).toBe("2br");
    expect(filter.kitchen).toBe("open");
    expect(filter.features).toBe("balcony");

    unit.find.mockClear();
    await GET(
      buildRequest("/api/v1/units/vacant", {
        query: { layout: "mansion", kitchen: '{"$ne":null}' },
      }),
    );
    const plain = unit.find.mock.calls[0][0];
    expect(plain.layout).toBeUndefined();
    expect(plain.kitchen).toBeUndefined();
  });

  it("answers an empty list when nothing is published", async () => {
    property.find.mockReturnValue(buildQuery([]));
    const body = await (await GET(buildRequest("/api/v1/units/vacant"))).json();
    expect(body).toMatchObject({ units: [], total: 0 });
    expect(unit.find).not.toHaveBeenCalled();
  });
});
