/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const notify = vi.hoisted(() => ({ notifyUser: vi.fn() }));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => notify);
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));

import { applyDueRentChanges, cancelRentChange, scheduleRentChange } from "@/lib/rent-changes";
import { earliestRentChangePeriod, rentForPeriod } from "@/lib/rent-period";

const { lease, property, tenant } = getModelStubs();
const owner = { userId: "o1", role: "admin" };
const NOW = new Date("2026-12-04T09:00:00.000Z");

const activeLease = (over: Record<string, unknown> = {}) => ({
  _id: "l1",
  tenantId: "t1",
  propertyId: "p1",
  ownerId: "o1",
  rentAmount: 20_000,
  status: "active",
  startDate: new Date("2026-01-01"),
  endDate: null,
  rentChanges: [],
  ...over,
});

beforeEach(() => {
  resetModelStubs();
  notify.notifyUser.mockReset().mockResolvedValue(true);
  property.findById.mockReturnValue(buildQuery({ billing: { rentNoticeDays: 30 } }));
  tenant.findById.mockReturnValue(buildQuery({ userId: "tu1" }));
  lease.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("rent for a month (TEN-2)", () => {
  const changes = [
    { fromAmount: 20_000, toAmount: 22_000, effectivePeriod: "2027-02", status: "scheduled" },
    { fromAmount: 18_000, toAmount: 20_000, effectivePeriod: "2026-06", status: "applied" },
    { fromAmount: 20_000, toAmount: 99_000, effectivePeriod: "2026-09", status: "cancelled" },
  ] as const;
  const row = { rentAmount: 20_000, rentChanges: [...changes] };

  it("uses the change in force that month, ignoring cancelled ones", () => {
    expect(rentForPeriod(row, "2026-05")).toBe(18_000);
    expect(rentForPeriod(row, "2026-06")).toBe(20_000);
    expect(rentForPeriod(row, "2026-10")).toBe(20_000);
    expect(rentForPeriod(row, "2027-02")).toBe(22_000);
    expect(rentForPeriod(row, "2027-08")).toBe(22_000);
  });

  it("a lease without changes keeps its rent", () => {
    expect(rentForPeriod({ rentAmount: 15_000 }, "2030-01")).toBe(15_000);
  });

  it("the earliest month is the first one starting after the notice", () => {
    // 4 Dec + 30 days = 3 Jan: February is the first whole month after.
    expect(earliestRentChangePeriod(NOW, 30)).toBe("2027-02");
    // 1 Dec + 31 days = 1 Jan exactly: January itself.
    expect(earliestRentChangePeriod(new Date("2026-12-01T00:00:00.000Z"), 31)).toBe("2027-01");
    expect(earliestRentChangePeriod(NOW, 0)).toBe("2027-01");
  });
});

describe("setting a rent change (TEN-2)", () => {
  it("only the owner side", async () => {
    await expect(
      scheduleRentChange({
        leaseId: "l1",
        actor: { userId: "c1", role: "custodian" },
        toAmount: 22_000,
        effectivePeriod: "2027-02",
        now: NOW,
      }),
    ).rejects.toThrow(/owner or the property manager/);
    expect(lease.updateOne).not.toHaveBeenCalled();
  });

  it("not sooner than the notice allows", async () => {
    lease.findOne.mockReturnValue(buildQuery(activeLease()));
    await expect(
      scheduleRentChange({
        leaseId: "l1",
        actor: owner,
        toAmount: 22_000,
        effectivePeriod: "2027-01",
        now: NOW,
      }),
    ).rejects.toMatchObject({
      status: 400,
      details: { earliestPeriod: "2027-02", noticeDays: 30 },
    });
  });

  it("one waiting change at a time", async () => {
    lease.findOne.mockReturnValue(
      buildQuery(
        activeLease({
          rentChanges: [
            {
              fromAmount: 20_000,
              toAmount: 21_000,
              effectivePeriod: "2027-03",
              status: "scheduled",
            },
          ],
        }),
      ),
    );
    await expect(
      scheduleRentChange({
        leaseId: "l1",
        actor: owner,
        toAmount: 22_000,
        effectivePeriod: "2027-02",
        now: NOW,
      }),
    ).rejects.toThrow(/already waiting/);
  });

  it("saved from the current rent, only if nothing else is waiting, and the tenant is told", async () => {
    lease.findOne.mockReturnValueOnce(buildQuery(activeLease())).mockReturnValueOnce(
      buildQuery(
        activeLease({
          rentChanges: [
            {
              _id: "rc1",
              fromAmount: 20_000,
              toAmount: 22_000,
              effectivePeriod: "2027-02",
              status: "scheduled",
            },
          ],
        }),
      ),
    );
    const view = await scheduleRentChange({
      leaseId: "l1",
      actor: owner,
      toAmount: 22_000,
      effectivePeriod: "2027-02",
      reason: "Annual review",
      now: NOW,
    });
    expect(lease.updateOne).toHaveBeenCalledWith(
      { _id: "l1", status: "active", "rentChanges.status": { $ne: "scheduled" } },
      {
        $push: {
          rentChanges: expect.objectContaining({
            fromAmount: 20_000,
            toAmount: 22_000,
            effectivePeriod: "2027-02",
            status: "scheduled",
            byUserId: "o1",
          }),
        },
      },
    );
    expect(view).toMatchObject({ id: "rc1", toAmount: 22_000, status: "scheduled" });
    expect(notify.notifyUser).toHaveBeenCalledWith(
      "tu1",
      expect.objectContaining({
        type: "lease:rent-change",
        body: "Your rent changes from KES 20,000 to KES 22,000 a month, starting 2027-02-01.",
      }),
    );
  });

  it("two saves at once: the second is refused", async () => {
    lease.findOne.mockReturnValue(buildQuery(activeLease()));
    lease.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(
      scheduleRentChange({
        leaseId: "l1",
        actor: owner,
        toAmount: 22_000,
        effectivePeriod: "2027-02",
        now: NOW,
      }),
    ).rejects.toThrow(/already waiting/);
    expect(notify.notifyUser).not.toHaveBeenCalled();
  });

  it("not past the end of the lease, and not the same rent", async () => {
    lease.findOne.mockReturnValue(buildQuery(activeLease({ endDate: new Date("2027-01-31") })));
    await expect(
      scheduleRentChange({
        leaseId: "l1",
        actor: owner,
        toAmount: 22_000,
        effectivePeriod: "2027-02",
        now: NOW,
      }),
    ).rejects.toThrow(/ends before/);
    lease.findOne.mockReturnValue(buildQuery(activeLease()));
    await expect(
      scheduleRentChange({
        leaseId: "l1",
        actor: owner,
        toAmount: 20_000,
        effectivePeriod: "2027-02",
        now: NOW,
      }),
    ).rejects.toThrow(/rent already/);
  });
});

describe("cancelling and applying (TEN-2)", () => {
  const waiting = {
    _id: "rc1",
    fromAmount: 20_000,
    toAmount: 22_000,
    effectivePeriod: "2027-02",
    status: "scheduled",
  };

  it("only a change that has not started", async () => {
    lease.findOne.mockReturnValue(
      buildQuery(activeLease({ rentChanges: [{ ...waiting, status: "applied" }] })),
    );
    await expect(
      cancelRentChange({ leaseId: "l1", changeId: "rc1", actor: owner, now: NOW }),
    ).rejects.toThrow(/not started/);

    lease.findOne.mockReturnValue(buildQuery(activeLease({ rentChanges: [waiting] })));
    await cancelRentChange({ leaseId: "l1", changeId: "rc1", actor: owner, now: NOW });
    expect(lease.updateOne).toHaveBeenCalledWith(
      { _id: "l1", rentChanges: { $elemMatch: { _id: "rc1", status: "scheduled" } } },
      {
        $set: {
          "rentChanges.$.status": "cancelled",
          "rentChanges.$.cancelledAt": NOW,
          "rentChanges.$.cancelledByUserId": "o1",
        },
      },
    );
    expect(notify.notifyUser).toHaveBeenCalledWith(
      "tu1",
      expect.objectContaining({ title: "Rent change cancelled" }),
    );
  });

  it("the daily step moves the rent once its month starts", async () => {
    lease.find.mockReturnValue(
      buildQuery([
        {
          _id: "l1",
          rentChanges: [waiting, { ...waiting, _id: "rc2", effectivePeriod: "2027-05" }],
        },
      ]),
    );
    const result = await applyDueRentChanges(new Date("2027-02-01T03:00:00.000Z"));
    expect(result).toEqual({ applied: 1 });
    expect(lease.updateOne).toHaveBeenCalledTimes(1);
    expect(lease.updateOne).toHaveBeenCalledWith(
      { _id: "l1", rentChanges: { $elemMatch: { _id: "rc1", status: "scheduled" } } },
      {
        $set: {
          rentAmount: 22_000,
          "rentChanges.$.status": "applied",
          "rentChanges.$.appliedAt": new Date("2027-02-01T03:00:00.000Z"),
        },
      },
    );
  });
});
