import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/models/BrokerAuthorization", () => ({
  BrokerAuthorization: getModelStubs().brokerAuthorization,
}));
vi.mock("@/models/BrokerProfile", () => ({ BrokerProfile: getModelStubs().brokerProfile }));
vi.mock("@/models/Listing", () => ({ Listing: getModelStubs().listing }));
vi.mock("@/models/ListingPublisher", () => ({
  ListingPublisher: getModelStubs().listingPublisher,
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { brokersForUnits, conflictingBrokerAuthorization, covers } from "@/lib/unit-broker";

const stubs = getModelStubs();
const PROPERTY = makeObjectId("prop");
const BLOCK = makeObjectId("block");
const UNIT = makeObjectId("unit");
const OTHER_UNIT = makeObjectId("unit2");
const BROKER = makeObjectId("broker");
const RIVAL = makeObjectId("rival");

const auth = (scopeType: "property" | "block" | "unit", scopeId: string, brokerId = BROKER) => ({
  brokerId,
  scopeType,
  scopeId,
  propertyId: PROPERTY,
});

beforeEach(() => {
  resetModelStubs();
});

describe("which approvals cover a unit", () => {
  const unit = { _id: UNIT, propertyId: PROPERTY, blockId: BLOCK };
  it("the unit itself, its block or the whole property", () => {
    expect(covers(auth("unit", UNIT), unit)).toBe(true);
    expect(covers(auth("block", BLOCK), unit)).toBe(true);
    expect(covers(auth("property", PROPERTY), unit)).toBe(true);
  });
  it("not another unit, block or property", () => {
    expect(covers(auth("unit", OTHER_UNIT), unit)).toBe(false);
    expect(covers(auth("block", makeObjectId("b2")), unit)).toBe(false);
    expect(covers({ ...auth("property", PROPERTY), propertyId: makeObjectId("p2") }, unit)).toBe(
      false,
    );
  });
});

describe("one broker per unit (decision 2026-12-02)", () => {
  const ask = (scopeType: "property" | "block" | "unit", scopeId: string, extra = {}) =>
    conflictingBrokerAuthorization({
      brokerId: BROKER,
      propertyId: PROPERTY,
      scopeType,
      scopeId,
      ...extra,
    });

  it("free when no other broker is approved on the property", async () => {
    stubs.brokerAuthorization.find.mockReturnValue(buildQuery([]));
    expect(await ask("unit", UNIT)).toBe(false);
    // Other brokers only: the query leaves the asking broker out.
    expect(stubs.brokerAuthorization.find).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: PROPERTY,
        brokerId: { $ne: BROKER },
        status: "active",
      }),
    );
  });

  it("taken when a rival holds the unit, its block or the property", async () => {
    for (const rival of [
      auth("unit", UNIT, RIVAL),
      auth("block", BLOCK, RIVAL),
      auth("property", PROPERTY, RIVAL),
    ]) {
      stubs.brokerAuthorization.find.mockReturnValue(buildQuery([rival]));
      expect(await ask("unit", UNIT, { unitBlockId: BLOCK })).toBe(true);
    }
  });

  it("a different unit of the same block is free", async () => {
    stubs.brokerAuthorization.find.mockReturnValue(buildQuery([auth("unit", OTHER_UNIT, RIVAL)]));
    expect(await ask("unit", UNIT, { unitBlockId: BLOCK })).toBe(false);
  });

  it("a block or property approval can't overlap a rival's unit in it", async () => {
    stubs.brokerAuthorization.find.mockReturnValue(buildQuery([auth("unit", UNIT, RIVAL)]));
    expect(await ask("block", BLOCK, { blockUnitIds: [UNIT] })).toBe(true);
    expect(await ask("block", makeObjectId("b2"), { blockUnitIds: [OTHER_UNIT] })).toBe(false);
    expect(await ask("property", PROPERTY)).toBe(true);
  });
});

describe("brokersForUnits", () => {
  it("names the verified broker and finds their share code on the live listing", async () => {
    stubs.brokerAuthorization.find.mockReturnValue(buildQuery([auth("unit", UNIT)]));
    stubs.brokerProfile.find.mockReturnValue(
      buildQuery([{ userId: BROKER, agencyName: "Kilimani Homes" }]),
    );
    stubs.user.find.mockReturnValue(buildQuery([{ _id: BROKER, name: "Juma" }]));
    stubs.listing.find.mockReturnValue(buildQuery([{ _id: "L1", unitId: UNIT }]));
    stubs.listingPublisher.find.mockReturnValue(
      buildQuery([{ listingId: "L1", publisherUserId: BROKER, shareCode: "brk_abc" }]),
    );

    const map = await brokersForUnits([
      { _id: UNIT, propertyId: PROPERTY, blockId: BLOCK },
      { _id: OTHER_UNIT, propertyId: PROPERTY, blockId: BLOCK },
    ]);
    expect(map.get(UNIT)).toEqual({
      brokerUserId: BROKER,
      name: "Kilimani Homes",
      shareCode: "brk_abc",
    });
    expect(map.has(OTHER_UNIT)).toBe(false);
  });

  it("uses the broker's own name without an agency, and skips unverified brokers", async () => {
    stubs.brokerAuthorization.find.mockReturnValue(
      buildQuery([auth("property", PROPERTY), auth("unit", OTHER_UNIT, RIVAL)]),
    );
    stubs.brokerProfile.find.mockReturnValue(buildQuery([{ userId: BROKER, agencyName: "" }]));
    stubs.user.find.mockReturnValue(buildQuery([{ _id: BROKER, name: "Juma Otieno" }]));
    stubs.listing.find.mockReturnValue(buildQuery([]));

    const map = await brokersForUnits([{ _id: UNIT, propertyId: PROPERTY }]);
    expect(map.get(UNIT)).toEqual({ brokerUserId: BROKER, name: "Juma Otieno" });
  });

  it("returns nothing (and asks nothing more) when no broker is approved", async () => {
    stubs.brokerAuthorization.find.mockReturnValue(buildQuery([]));
    expect((await brokersForUnits([{ _id: UNIT, propertyId: PROPERTY }])).size).toBe(0);
    expect(stubs.brokerProfile.find).not.toHaveBeenCalled();
  });
});
