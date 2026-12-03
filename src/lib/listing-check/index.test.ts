/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const rows = { sale: [] as unknown[], broker: [] as unknown[], property: [] as unknown[] };
  const chain = (key: keyof typeof rows) => {
    const q = {
      select: () => q,
      limit: () => q,
      sort: () => q,
      lean: () => Promise.resolve(rows[key]),
    };
    return q;
  };
  return {
    rows,
    saleFind: vi.fn((_filter: Record<string, unknown>) => chain("sale")),
    brokerFind: vi.fn((_filter: Record<string, unknown>) => chain("broker")),
    propertyFind: vi.fn((_filter: Record<string, unknown>) => chain("property")),
    checkCreate: vi.fn(),
    fingerprint: vi.fn(),
    flag: vi.fn(),
  };
});

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/SaleListing", () => ({ SaleListing: { find: m.saleFind } }));
vi.mock("@/models/BrokerListing", () => ({ BrokerListing: { find: m.brokerFind } }));
vi.mock("@/models/Property", () => ({ Property: { find: m.propertyFind } }));
vi.mock("@/models/ListingFlag", () => ({ ListingFlag: { updateMany: vi.fn() } }));
vi.mock("@/models/ListingCheck", () => ({
  ListingCheck: { create: m.checkCreate, find: vi.fn() },
}));
vi.mock("@/lib/listing-fingerprint", () => ({
  fingerprintListingPhotos: m.fingerprint,
  flagDuplicatePhotos: m.flag,
}));

import { findSameHome, type ListingCheckInput, runListingCheck } from "./index";
import { brokerCheckInput, propertyCheckInput, saleCheckInput } from "./subjects";

const ID = "64b000000000000000000001";

function sale(overrides: Partial<Parameters<typeof saleCheckInput>[0]> = {}): ListingCheckInput {
  return saleCheckInput(
    {
      _id: ID,
      ownerId: "owner-1",
      propertyId: "prop-1",
      title: "Sunrise Apartments",
      description: "Three bedrooms with a balcony.",
      area: "Kilimani",
      county: "Nairobi",
      photos: [{ url: "https://x.ufs.sh/f/a" }, { url: "https://x.ufs.sh/f/b" }],
      ...overrides,
    },
    { title: "Sunrise Apartments", location: "Kilimani, Nairobi" },
  );
}

beforeEach(() => {
  m.rows.sale = [];
  m.rows.broker = [];
  m.rows.property = [];
  m.saleFind.mockClear();
  m.brokerFind.mockClear();
  m.propertyFind.mockClear();
  m.checkCreate.mockReset().mockResolvedValue({});
  m.fingerprint.mockReset().mockResolvedValue({
    hashes: new Map([
      ["https://x.ufs.sh/f/a", "0000000000000000"],
      ["https://x.ufs.sh/f/b", "ffffffffffffffff"],
    ]),
    unreadable: [],
    repeated: 0,
  });
  m.flag.mockReset().mockResolvedValue({ newFlags: 0, openFlags: 0, openPhotos: 0 });
});

describe("runListingCheck", () => {
  it("passes a clean listing and records the run", async () => {
    const result = await runListingCheck(sale());
    expect(result).toEqual({ passed: true, reasons: [], matches: [] });
    expect(m.checkCreate).toHaveBeenCalledWith(
      expect.objectContaining({ subject: "sale", subjectId: ID, passed: true, photosChecked: 2 }),
    );
  });

  it("compares sale photos with every other property, never the owner's own", async () => {
    await runListingCheck(sale());
    expect(m.fingerprint).toHaveBeenCalledWith({
      listingId: `sl:${ID}`,
      propertyId: "prop-1",
      urls: ["https://x.ufs.sh/f/a", "https://x.ufs.sh/f/b"],
    });
  });

  it("sends text problems to a person", async () => {
    const result = await runListingCheck(sale({ description: "Call 0712 345 678" }));
    expect(result.passed).toBe(false);
    expect(result.reasons).toEqual([{ code: "contact_phone", field: "description" }]);
  });

  it("reports photos matching another home, repeated or unreadable", async () => {
    m.fingerprint.mockResolvedValue({
      hashes: new Map([["https://x.ufs.sh/f/a", "0000000000000000"]]),
      unreadable: ["https://x.ufs.sh/f/b"],
      repeated: 1,
    });
    m.flag.mockResolvedValue({ newFlags: 2, openFlags: 2, openPhotos: 1 });
    const result = await runListingCheck(sale());
    expect(result.passed).toBe(false);
    expect(result.reasons).toEqual([
      { code: "duplicate_photo", count: 1 },
      { code: "repeated_photo", count: 1 },
      { code: "photo_unreadable", count: 1 },
    ]);
  });

  it("never passes when the check itself fails", async () => {
    m.fingerprint.mockRejectedValue(new Error("network down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runListingCheck(sale());
    expect(result.passed).toBe(false);
    expect(result.reasons).toEqual([{ code: "check_failed" }]);
    errors.mockRestore();
  });

  it("sends a listing the system admin rejected before to a person", async () => {
    const result = await runListingCheck(sale({ reviewHold: true }));
    expect(result.passed).toBe(false);
    expect(result.reasons).toEqual([{ code: "previously_rejected" }]);
  });

  it("keeps its result when the record cannot be saved", async () => {
    m.checkCreate.mockRejectedValue(new Error("write failed"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await runListingCheck(sale());
    expect(result.passed).toBe(true);
    warn.mockRestore();
  });
});

describe("findSameHome", () => {
  it("flags another owner's property with the same name in the same place", async () => {
    m.rows.property = [
      { _id: "prop-9", title: "Sunrise  Apartments", location: "Kilimani, Nairobi" },
    ];
    const result = await runListingCheck(sale());
    expect(result.passed).toBe(false);
    expect(result.reasons).toEqual([{ code: "same_home" }]);
    expect(result.matches).toEqual([
      {
        subject: "property",
        id: "prop-9",
        title: "Sunrise  Apartments",
        place: "Kilimani, Nairobi",
        why: "name",
      },
    ]);
  });

  it("ignores the same name in a different place", async () => {
    m.rows.property = [{ _id: "prop-9", title: "Sunrise Apartments", location: "Nyali, Mombasa" }];
    m.rows.sale = [{ _id: "s-2", title: "Sunrise Apartments", area: "Nyali", county: "Mombasa" }];
    expect(await findSameHome(sale().sameHome, ID)).toEqual([]);
  });

  it("never compares a sale listing with its own property or itself", async () => {
    await findSameHome(sale().sameHome, ID);
    const saleFilter = m.saleFind.mock.calls[0][0] as Record<string, unknown>;
    expect(saleFilter._id).toEqual({ $ne: ID });
    // Listings still being checked count too (they are claimed as submitted first).
    expect(saleFilter.status).toEqual({ $in: ["submitted", "approved"] });
    expect(saleFilter.propertyId).toEqual({ $ne: "prop-1" });
    const propertyFilter = m.propertyFind.mock.calls[0][0] as Record<string, unknown>;
    expect(propertyFilter._id).toEqual({ $ne: "prop-1" });
  });

  it("matches broker listings by exact address or by another broker's same owner phone", async () => {
    const input = brokerCheckInput({
      _id: ID,
      brokerUserId: "broker-1",
      purpose: "rent",
      title: "Garden Villa",
      area: "Karen",
      county: "Nairobi",
      exactLocation: { address: "Plot 12, Karen Road" },
      ownerContact: { phone: "+254712345678" },
    });
    m.rows.broker = [
      {
        _id: "bl-2",
        title: "Lovely home",
        area: "Westlands",
        county: "Nairobi",
        brokerUserId: "broker-2",
        exactLocation: { address: "plot 12 karen road" },
        ownerContact: { phone: "+254700000000" },
      },
      {
        _id: "bl-3",
        title: "Other home",
        area: "Karen",
        county: "Nairobi",
        brokerUserId: "broker-3",
        exactLocation: { address: "Somewhere else entirely" },
        ownerContact: { phone: "0712345678" },
      },
      {
        _id: "bl-4",
        title: "Own other home",
        area: "Karen",
        county: "Nairobi",
        brokerUserId: "broker-1",
        exactLocation: { address: "Another plot nearby" },
        ownerContact: { phone: "0712345678" },
      },
    ];
    const matches = await findSameHome(input.sameHome, ID);
    expect(matches.map((x) => [x.id, x.why])).toEqual([
      ["bl-2", "address"],
      ["bl-3", "owner_phone"],
    ]);
    const filter = m.brokerFind.mock.calls[0][0] as Record<string, unknown>;
    expect(filter._id).toEqual({ $ne: ID });
    expect(filter.purpose).toBe("rent");
  });

  it("checks a property against other properties and brokers' listings", async () => {
    const input = propertyCheckInput({
      _id: ID,
      ownerId: "owner-1",
      title: "Palm Court",
      location: "Nyali, Mombasa",
      images: [],
    });
    m.rows.broker = [{ _id: "bl-7", title: "Palm Court", area: "Nyali", county: "Mombasa" }];
    const matches = await findSameHome(input.sameHome, ID);
    expect(matches).toEqual([
      { subject: "broker", id: "bl-7", title: "Palm Court", place: "Nyali, Mombasa", why: "name" },
    ]);
    const propertyFilter = m.propertyFind.mock.calls[0][0] as Record<string, unknown>;
    expect(propertyFilter._id).toEqual({ $ne: ID });
  });
});
