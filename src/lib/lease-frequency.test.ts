/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));

import { setLeaseFrequency } from "@/lib/lease-frequency";

const { invoice, lease, tenant } = getModelStubs();
const owner = { userId: "o1", role: "admin" };
const NOW = new Date("2027-01-10T09:00:00.000Z");

beforeEach(() => {
  resetModelStubs();
  lease.findOne.mockReturnValue(
    buildQuery({
      _id: "l1",
      tenantId: "t1",
      status: "active",
      frequency: "monthly",
      startDate: new Date("2026-03-01"),
    }),
  );
  lease.updateOne.mockResolvedValue({ modifiedCount: 1 });
  tenant.findById.mockReturnValue(buildQuery({ userId: "" }));
});

describe("changing how rent is billed (INV-8)", () => {
  it("owner side only", async () => {
    await expect(
      setLeaseFrequency({
        leaseId: "l1",
        actor: { userId: "c", role: "caretaker" },
        frequency: "yearly",
        now: NOW,
      }),
    ).rejects.toThrow(/owner or the property manager/);
  });

  it("starts after the months already billed, so none is billed twice", async () => {
    // A quarter from December is billed: Dec, Jan, Feb.
    invoice.findOne.mockReturnValue(buildQuery({ period: "2026-12", months: 3 }));
    const result = await setLeaseFrequency({
      leaseId: "l1",
      actor: owner,
      frequency: "monthly",
      now: NOW,
    }).catch((e) => e);
    // Already monthly: refused.
    expect(String(result)).toMatch(/already billed that way/);

    const yearly = await setLeaseFrequency({
      leaseId: "l1",
      actor: owner,
      frequency: "yearly",
      now: NOW,
    });
    expect(yearly).toEqual({ frequency: "yearly", billingFrom: "2027-03" });

    invoice.findOne.mockReturnValue(buildQuery(null));
    const fresh = await setLeaseFrequency({
      leaseId: "l1",
      actor: owner,
      frequency: "quarterly",
      now: NOW,
    });
    expect(fresh.billingFrom).toBe("2027-01");
  });
});
