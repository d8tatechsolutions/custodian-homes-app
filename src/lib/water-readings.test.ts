/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/WaterReading", async () => {
  const { createModelStub } = await import("@/test/utils/model-mocks");
  return { WaterReading: createModelStub() };
});

import { attachWaterReadings, recordReading, waterCharge } from "@/lib/water-readings";
import { WaterReading as WaterReadingModel } from "@/models/WaterReading";

const reading = WaterReadingModel as unknown as ReturnType<
  typeof import("@/test/utils/model-mocks").createModelStub
>;
const { invoice, lease, property, unit } = getModelStubs();
const NOW = new Date("2027-01-20T09:00:00.000Z");

beforeEach(() => {
  resetModelStubs();
  for (const fn of Object.values(reading)) fn.mockReset();
  unit.findById.mockReturnValue(buildQuery({ _id: "u1", propertyId: "p1" }));
  property.findById.mockReturnValue(
    buildQuery({ _id: "p1", ownerId: "o1", billing: { waterRate: 150 } }),
  );
  lease.findOne.mockReturnValue(buildQuery({ tenantId: "t1" }));
  reading.create.mockImplementation(async (doc: Record<string, unknown>) => ({
    ...doc,
    _id: "r1",
  }));
  reading.updateOne.mockResolvedValue({ modifiedCount: 1 });
  invoice.updateOne.mockResolvedValue({ modifiedCount: 1 });
  invoice.findOne.mockReturnValue(buildQuery(null));
});

describe("water readings (INV-7)", () => {
  it("units used times the rate", () => {
    expect(waterCharge(120, 132.5, 150)).toEqual({ units: 12.5, amount: 1875 });
  });

  it("needs a water rate, a previous reading the first time, and no going backwards", async () => {
    property.findById.mockReturnValue(buildQuery({ _id: "p1", ownerId: "o1", billing: {} }));
    await expect(
      recordReading({
        unitId: "u1",
        period: "2027-01",
        currentReading: 10,
        actorUserId: "c1",
        now: NOW,
      }),
    ).rejects.toThrow(/water rate/);

    property.findById.mockReturnValue(
      buildQuery({ _id: "p1", ownerId: "o1", billing: { waterRate: 150 } }),
    );
    reading.findOne.mockReturnValue(buildQuery(null));
    await expect(
      recordReading({
        unitId: "u1",
        period: "2027-01",
        currentReading: 10,
        actorUserId: "c1",
        now: NOW,
      }),
    ).rejects.toThrow(/previous reading/);

    reading.findOne.mockReturnValue(buildQuery({ currentReading: 50 }));
    await expect(
      recordReading({
        unitId: "u1",
        period: "2027-01",
        currentReading: 40,
        actorUserId: "c1",
        now: NOW,
      }),
    ).rejects.toThrow(/lower/);

    await expect(
      recordReading({
        unitId: "u1",
        period: "2027-03",
        currentReading: 60,
        actorUserId: "c1",
        now: NOW,
      }),
    ).rejects.toThrow(/future/);
    expect(reading.create).not.toHaveBeenCalled();
  });

  it("charged to the tenant on the lease, at once when their invoice is unpaid", async () => {
    reading.findOne.mockReturnValue(buildQuery({ currentReading: 120 }));
    invoice.findOne.mockReturnValue(
      buildQuery({ _id: "i1", unitId: "u1", tenantId: "t1", period: "2027-01" }),
    );
    reading.find.mockReturnValue(
      buildQuery([
        {
          _id: "r1",
          unitId: "u1",
          tenantId: "t1",
          period: "2027-01",
          amount: 1500,
          status: "recorded",
        },
      ]),
    );
    const result = await recordReading({
      unitId: "u1",
      period: "2027-01",
      currentReading: 130,
      actorUserId: "c1",
      now: NOW,
    });
    expect(result).toEqual({ id: "r1", units: 10, amount: 1500, rate: 150 });
    expect(reading.create).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", previousReading: 120, amount: 1500 }),
    );
    expect(invoice.updateOne).toHaveBeenCalledWith(
      { _id: "i1", status: { $in: ["pending", "new"] } },
      {
        $push: { lines: { kind: "water", label: "Water", amount: 1500 } },
        $inc: { amountDue: 1500 },
      },
    );
  });

  it("one reading per unit per month", async () => {
    reading.findOne.mockReturnValue(buildQuery({ currentReading: 120 }));
    reading.create.mockRejectedValue(Object.assign(new Error("dup"), { code: 11000 }));
    await expect(
      recordReading({
        unitId: "u1",
        period: "2027-01",
        currentReading: 130,
        actorUserId: "c1",
        now: NOW,
      }),
    ).rejects.toThrow(/already has a reading/);
  });

  it("a reading is claimed before billing, and put back if the invoice was paid meanwhile", async () => {
    reading.find.mockReturnValue(
      buildQuery([
        {
          _id: "r1",
          unitId: "u1",
          tenantId: "t1",
          period: "2027-01",
          amount: 1500,
          status: "recorded",
        },
      ]),
    );
    invoice.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const added = await attachWaterReadings({
      _id: "i1",
      unitId: "u1",
      tenantId: "t1",
      period: "2027-01",
    });
    expect(added).toBe(0);
    expect(reading.updateOne).toHaveBeenNthCalledWith(
      1,
      { _id: "r1", status: "recorded" },
      { $set: { status: "billed", invoiceId: "i1" } },
    );
    expect(reading.updateOne).toHaveBeenNthCalledWith(
      2,
      { _id: "r1", status: "billed", invoiceId: "i1" },
      { $set: { status: "recorded", invoiceId: "" } },
    );
  });
});
