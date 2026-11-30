/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest } from "@/test/utils/api-request";
import { makeObjectId, makeProperty } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));

import { POST } from "@/app/api/v1/saved/lookup/route";
import { PUBLIC_PROPERTY_FIELDS } from "@/lib/public-property";

const { property, unit } = getModelStubs();
const HOME = makeObjectId("saved-home");
const GONE = makeObjectId("saved-gone");
const UNIT = makeObjectId("saved-unit");
const UNIT_HOME = makeObjectId("saved-unit-home");

const lookup = (body: unknown) =>
  POST(buildRequest("/api/v1/saved/lookup", { method: "POST", body }));

describe("POST /api/v1/saved/lookup", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("works signed out and returns only public, vacant homes with unit counts", async () => {
    property.find
      .mockReturnValueOnce(buildQuery([makeProperty({ _id: HOME, published: true })]))
      .mockReturnValueOnce(buildQuery([]));
    // No unit ids, so the only unit query is the count.
    unit.find.mockReturnValueOnce(
      buildQuery([
        { propertyId: HOME, status: "available" },
        { propertyId: HOME, status: "occupied" },
      ]),
    );

    const res = await lookup({ propertyIds: [HOME, GONE], unitIds: [] });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(property.find).toHaveBeenCalledWith({
      _id: { $in: [HOME, GONE] },
      published: true,
      status: "available",
      deletedAt: null,
    });
    expect(property.find.mock.results[0].value.select).toHaveBeenCalledWith(PUBLIC_PROPERTY_FIELDS);
    expect(body.data.properties).toHaveLength(1);
    expect(body.data.properties[0]).toMatchObject({ _id: HOME, unitsTotal: 2, unitsVacant: 1 });
    expect(body.data.missing).toEqual({ properties: [GONE], units: [] });
  });

  it("returns only vacant units on listed homes, as the public page does", async () => {
    unit.find.mockReturnValueOnce(
      buildQuery([{ _id: UNIT, propertyId: UNIT_HOME, name: "A1", status: "available" }]),
    );
    property.find.mockReturnValueOnce(
      buildQuery([{ _id: UNIT_HOME, title: "Home", location: "Nairobi", price: 1 }]),
    );

    const res = await lookup({ unitIds: [UNIT] });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({ _id: { $in: [UNIT] }, status: "available" });
    expect(property.find).toHaveBeenCalledWith({
      _id: { $in: [UNIT_HOME] },
      published: true,
      status: "available",
      deletedAt: null,
    });
    expect(body.data.units[0]).toMatchObject({ _id: UNIT, property: { _id: UNIT_HOME } });
  });

  it("drops a unit whose home is not published", async () => {
    unit.find.mockReturnValueOnce(buildQuery([{ _id: UNIT, propertyId: UNIT_HOME }]));
    property.find.mockReturnValueOnce(buildQuery([]));

    const body = await (await lookup({ unitIds: [UNIT] })).json();
    expect(body.data.units).toEqual([]);
    expect(body.data.missing.units).toEqual([UNIT]);
  });

  it.each([
    ["operator objects", { propertyIds: [{ $ne: null }] }],
    ["invalid ids", { propertyIds: ["not-an-id"] }],
    [
      "more than 50 ids",
      { propertyIds: Array.from({ length: 51 }, (_, i) => makeObjectId(`p${i}`)) },
    ],
    ["unknown fields", { propertyIds: [], userId: "x" }],
    ["a non-object body", ["x"]],
  ])("rejects %s", async (_label, body) => {
    const res = await lookup(body);
    expect(res.status).toBe(400);
    expect(property.find).not.toHaveBeenCalled();
  });
});
