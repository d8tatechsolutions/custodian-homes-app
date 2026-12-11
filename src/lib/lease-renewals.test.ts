/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const notify = vi.hoisted(() => ({ notifyUser: vi.fn() }));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => notify);
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));

import { runLeaseRenewalReminders, setLeaseTerm } from "@/lib/lease-renewals";

const { lease, tenant, managerAppointment } = getModelStubs();
const owner = { userId: "o1", role: "admin" };
const NOW = new Date("2026-12-04T09:00:00.000Z");
const END = new Date("2027-01-31T00:00:00.000Z");

const row = (over: Record<string, unknown> = {}) => ({
  _id: "l1",
  tenantId: "t1",
  propertyId: "p1",
  ownerId: "o1",
  status: "active",
  startDate: new Date("2026-02-01"),
  endDate: END,
  ...over,
});

beforeEach(() => {
  resetModelStubs();
  notify.notifyUser.mockReset().mockResolvedValue(true);
  tenant.findById.mockReturnValue(buildQuery({ name: "TEST - Amina", userId: "tu1" }));
  managerAppointment.findOne.mockReturnValue(buildQuery(null));
  lease.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("setting and renewing a term (TEN-3)", () => {
  it("only the owner side", async () => {
    await expect(
      setLeaseTerm({
        leaseId: "l1",
        actor: { userId: "c1", role: "caretaker" },
        endDate: new Date("2028-01-31"),
        now: NOW,
      }),
    ).rejects.toThrow(/owner or the property manager/);
  });

  it("a renewal ends later than now and later than the current end", async () => {
    lease.findOne.mockReturnValue(buildQuery(row()));
    await expect(
      setLeaseTerm({ leaseId: "l1", actor: owner, endDate: new Date("2027-01-15"), now: NOW }),
    ).rejects.toThrow(/after the current end/);
    await expect(
      setLeaseTerm({ leaseId: "l1", actor: owner, endDate: new Date("2026-12-04"), now: NOW }),
    ).rejects.toThrow(/future/);
    await expect(
      setLeaseTerm({ leaseId: "l1", actor: owner, endDate: new Date("2040-01-01"), now: NOW }),
    ).rejects.toThrow(/10 years/);
    expect(lease.updateOne).not.toHaveBeenCalled();
  });

  it("renews only if the term is still what was read, keeps history and tells the tenant", async () => {
    lease.findOne.mockReturnValue(buildQuery(row()));
    const next = new Date("2028-01-31T00:00:00.000Z");
    await setLeaseTerm({ leaseId: "l1", actor: owner, endDate: next, now: NOW });
    expect(lease.updateOne).toHaveBeenCalledWith(
      { _id: "l1", status: "active", endDate: END },
      {
        $set: { endDate: next },
        $push: { renewals: { previousEndDate: END, newEndDate: next, byUserId: "o1" } },
      },
    );
    expect(notify.notifyUser).toHaveBeenCalledWith(
      "tu1",
      expect.objectContaining({
        type: "lease:renewal",
        title: "Lease renewed",
        body: "Your lease now runs until 2028-01-31.",
      }),
    );
  });

  it("month to month, but only from a lease that has an end", async () => {
    lease.findOne.mockReturnValue(buildQuery(row()));
    await setLeaseTerm({ leaseId: "l1", actor: owner, endDate: null, now: NOW });
    expect(lease.updateOne).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ $set: { endDate: null } }),
    );
    lease.findOne.mockReturnValue(buildQuery(row({ endDate: null })));
    await expect(
      setLeaseTerm({ leaseId: "l1", actor: owner, endDate: null, now: NOW }),
    ).rejects.toThrow(/already runs month to month/);
  });

  it("two saves at once: the second is refused", async () => {
    lease.findOne.mockReturnValue(buildQuery(row()));
    lease.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(
      setLeaseTerm({ leaseId: "l1", actor: owner, endDate: new Date("2028-01-31"), now: NOW }),
    ).rejects.toThrow(/changed/);
    expect(notify.notifyUser).not.toHaveBeenCalled();
  });
});

describe("renewal reminders (TEN-3)", () => {
  it("60 days ahead and on ending, to the owner and the manager, once each", async () => {
    lease.find
      .mockReturnValueOnce(buildQuery([row()]))
      .mockReturnValueOnce(buildQuery([row({ _id: "l2", endDate: new Date("2026-12-01") })]));
    managerAppointment.findOne.mockReturnValue(buildQuery({ managerUserId: "m1" }));

    const result = await runLeaseRenewalReminders(NOW);
    expect(result).toEqual({ upcoming: 1, ended: 1 });
    const to = notify.notifyUser.mock.calls.map(([userId, n]) => `${userId}:${n.title}`);
    expect(to).toEqual([
      "o1:A lease ends soon",
      "m1:A lease ends soon",
      "tu1:Your lease ends soon",
      "o1:A lease has ended",
      "m1:A lease has ended",
    ]);
    expect(notify.notifyUser.mock.calls[0][1].body).toBe(
      "The lease of TEST - Amina ends on 2027-01-31. Renew it, or let it end.",
    );
    // Claimed on the lease before sending.
    expect(lease.updateOne).toHaveBeenCalledWith(
      { _id: "l1", endDate: END, renewalReminderFor: { $ne: END } },
      { $set: { renewalReminderFor: END } },
    );
  });

  it("a reminder already claimed is not sent again", async () => {
    lease.find.mockReturnValueOnce(buildQuery([row()])).mockReturnValueOnce(buildQuery([]));
    lease.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const result = await runLeaseRenewalReminders(NOW);
    expect(result).toEqual({ upcoming: 0, ended: 0 });
    expect(notify.notifyUser).not.toHaveBeenCalled();
  });
});
