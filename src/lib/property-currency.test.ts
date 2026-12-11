/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, createModelStub } from "@/test/utils/model-mocks";

const m = vi.hoisted(() => ({
  getRates: vi.fn(),
  recordAudit: vi.fn(),
}));
vi.mock("@/lib/fx-rates", () => ({ getRates: m.getRates }));
vi.mock("@/lib/audit-records", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/models/Property", () => ({ Property: createModelStub() }));
vi.mock("@/models/Block", () => ({ Block: createModelStub() }));
vi.mock("@/lib/db-transaction", () => ({
  inTransaction: (work: (session: unknown) => unknown) => work("session"),
}));
vi.mock("@/models/Listing", () => ({ Listing: createModelStub() }));
vi.mock("@/models/WaterReading", () => ({ WaterReading: createModelStub() }));
vi.mock("@/models/Unit", () => ({ Unit: createModelStub() }));
vi.mock("@/models/Lease", () => ({ Lease: createModelStub() }));
vi.mock("@/models/ServiceFeeItem", () => ({ ServiceFeeItem: createModelStub() }));
vi.mock("@/models/UnitServiceFeeOverride", () => ({ UnitServiceFeeOverride: createModelStub() }));

import {
  allowedCurrencies,
  CurrencyChangeError,
  changePropertyCurrency,
  quoteCurrencyChange,
} from "@/lib/property-currency";
import { Block } from "@/models/Block";
import { Lease } from "@/models/Lease";
import { Listing } from "@/models/Listing";
import { Property } from "@/models/Property";
import { ServiceFeeItem } from "@/models/ServiceFeeItem";
import { Unit } from "@/models/Unit";
import { UnitServiceFeeOverride } from "@/models/UnitServiceFeeOverride";
import { WaterReading } from "@/models/WaterReading";

type Stub = ReturnType<typeof createModelStub>;
const property = Property as unknown as Stub;
const block = Block as unknown as Stub;
const unit = Unit as unknown as Stub;
const lease = Lease as unknown as Stub;
const listing = Listing as unknown as Stub;
const reading = WaterReading as unknown as Stub;
const fee = ServiceFeeItem as unknown as Stub;
const override = UnitServiceFeeOverride as unknown as Stub;

const QUOTE = {
  base: "USD",
  rates: { USD: 1, KES: 125, UGX: 3700 },
  source: "openexchangerates",
  publishedAt: "2026-12-11T10:00:00.000Z",
  fetchedAt: "2026-12-11T10:01:00.000Z",
  stale: false,
  flagged: [],
};
const actor = { userId: "owner-1", role: "admin" };

beforeEach(() => {
  vi.clearAllMocks();
  m.getRates.mockResolvedValue(QUOTE);
  for (const s of [property, block, unit, lease, listing, reading, fee, override]) {
    s.find.mockReturnValue(buildQuery([]));
    s.updateOne.mockResolvedValue({ modifiedCount: 1 });
    s.bulkWrite.mockResolvedValue({});
  }
});

describe("property currency (client decision 2026-12-11)", () => {
  it("offers the country's currency and USD, keeping the current one", () => {
    expect(allowedCurrencies({ country: "KE" })).toEqual(["KES", "USD"]);
    expect(allowedCurrencies({ country: "SO", currency: "USD" })).toEqual(["USD"]);
    // No currency on the record: it bills in KES today, so KES stays a choice.
    expect(allowedCurrencies({ country: "SO" })).toEqual(["USD", "KES"]);
    expect(allowedCurrencies({ country: "UG", currency: "KES" })).toEqual(["UGX", "USD", "KES"]);
  });

  it("quotes the rate through USD and refuses stale or missing rates", async () => {
    const q = await quoteCurrencyChange({ country: "KE" }, "USD");
    expect(q).toMatchObject({ from: "KES", to: "USD", rate: 0.008 });
    await expect(quoteCurrencyChange({ country: "KE" }, "KES")).rejects.toThrow("already bills");
    await expect(quoteCurrencyChange({ country: "KE" }, "UGX")).rejects.toBeInstanceOf(
      CurrencyChangeError,
    );
    m.getRates.mockResolvedValue({ ...QUOTE, stale: true });
    await expect(quoteCurrencyChange({ country: "KE" }, "USD")).rejects.toMatchObject({
      status: 503,
    });
  });

  it("refuses when the confirmed rate moved more than 1%", async () => {
    property.findById.mockReturnValue(buildQuery({ _id: "p1", country: "KE", price: 50_000 }));
    await expect(
      changePropertyCurrency({ propertyId: "p1", to: "USD", confirmedRate: 0.0085, actor }),
    ).rejects.toMatchObject({ status: 409 });
    expect(property.updateOne).not.toHaveBeenCalled();
  });

  it("converts every price setting and running lease, and records it", async () => {
    property.findById.mockReturnValue(
      buildQuery({
        _id: "p1",
        country: "KE",
        price: 50_000,
        billing: { lateFee: { cap: 2_500 }, waterRate: 150 },
        blocks: [{ name: "A", rentOverride: 40_000, floors: [{ rentOverride: null }] }],
      }),
    );
    block.find.mockReturnValue(buildQuery([{ _id: "b1", rentOverride: 30_000 }]));
    unit.find.mockReturnValue(buildQuery([{ _id: "u1", rent: 25_000, serviceCharge: 1_000 }]));
    fee.find.mockReturnValue(buildQuery([{ _id: "f1", amount: 500 }]));
    override.find.mockReturnValue(buildQuery([{ _id: "o1", amount: 750 }]));
    reading.find.mockReturnValue(buildQuery([{ _id: "w1", amount: 1_500, rate: 150 }]));
    listing.find.mockReturnValue(buildQuery([{ _id: "s1", askingRent: 25_000, serviceCharge: 0 }]));
    lease.find.mockReturnValue(
      buildQuery([
        {
          _id: "l1",
          rentAmount: 25_000,
          rentChanges: [
            { status: "scheduled", fromAmount: 25_000, toAmount: 27_500 },
            { status: "applied", fromAmount: 20_000, toAmount: 25_000 },
          ],
        },
        { _id: "l2", rentAmount: 100, currency: "USD" },
      ]),
    );

    const result = await changePropertyCurrency({
      propertyId: "p1",
      to: "USD",
      confirmedRate: 0.008,
      actor,
    });

    expect(result).toMatchObject({ from: "KES", to: "USD", units: 1, leases: 1 });
    const set = property.updateOne.mock.calls[0][1].$set;
    expect(set).toMatchObject({
      currency: "USD",
      price: 400,
      "billing.lateFee.cap": 20,
      "billing.waterRate": 1.2,
    });
    expect(set.blocks[0]).toMatchObject({ rentOverride: 320, floors: [{ rentOverride: null }] });
    expect(block.bulkWrite.mock.calls[0][0][0].updateOne.update.$set).toEqual({
      rentOverride: 240,
    });
    expect(unit.bulkWrite.mock.calls[0][0][0].updateOne.update.$set).toEqual({
      rent: 200,
      serviceCharge: 8,
    });
    expect(fee.bulkWrite.mock.calls[0][0][0].updateOne.update.$set).toEqual({ amount: 4 });
    expect(override.bulkWrite.mock.calls[0][0][0].updateOne.update.$set).toEqual({ amount: 6 });
    // Homes advertised for rent move too, or they would show the old number in dollars.
    expect(listing.bulkWrite.mock.calls[0][0][0].updateOne.update.$set).toEqual({
      askingRent: 200,
      serviceCharge: 0,
    });
    // Every write is in the one transaction.
    for (const s of [block, unit, fee, override, listing, lease]) {
      expect(s.bulkWrite.mock.calls[0][1]).toEqual({ session: "session" });
    }
    // Only the KES lease is converted, with every rent change: past ones still set the rent.
    const leaseOps = lease.bulkWrite.mock.calls[0][0];
    expect(leaseOps).toHaveLength(1);
    expect(leaseOps[0].updateOne.update.$set).toMatchObject({
      currency: "USD",
      rentAmount: 200,
      rentChanges: [
        { status: "scheduled", fromAmount: 200, toAmount: 220 },
        { status: "applied", fromAmount: 160, toAmount: 200 },
      ],
    });
    expect(reading.bulkWrite.mock.calls[0][0][0].updateOne.update.$set).toEqual({
      amount: 12,
      rate: 1.2,
      currency: "USD",
    });
    expect(m.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "property.currency_changed" }),
    );
  });

  it("converts once when pressed twice", async () => {
    property.findById.mockReturnValue(buildQuery({ _id: "p1", country: "KE", price: 50_000 }));
    property.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(
      changePropertyCurrency({ propertyId: "p1", to: "USD", confirmedRate: 0.008, actor }),
    ).rejects.toMatchObject({ status: 409 });
    expect(unit.bulkWrite).not.toHaveBeenCalled();
    expect(m.recordAudit).not.toHaveBeenCalled();
  });
});
