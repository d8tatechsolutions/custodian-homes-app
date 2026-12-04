/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/audit-records", () => ({ recordAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));

import { runTenantRetention } from "@/lib/tenant-retention";

const { tenant, lease } = getModelStubs();
const NOW = new Date("2035-01-01T03:00:00.000Z");

beforeEach(() => {
  resetModelStubs();
  tenant.find.mockReturnValue(buildQuery([{ _id: "t1" }]));
  tenant.updateOne.mockReturnValue(buildQuery({ modifiedCount: 1 }));
});

describe("tenant records after 7 years (OPS-3)", () => {
  it("anonymised once the last lease ended more than 7 years ago", async () => {
    lease.find.mockReturnValue(buildQuery([{ status: "ended", endDate: new Date("2027-06-30") }]));
    expect(await runTenantRetention(NOW)).toEqual({ anonymised: 1 });
    expect(tenant.updateOne).toHaveBeenCalledWith(
      { _id: "t1", anonymisedAt: null },
      { $set: expect.objectContaining({ name: "Former tenant", email: "", phone: "" }) },
    );
  });

  it("kept while a lease is active or ended less than 7 years ago", async () => {
    lease.find.mockReturnValue(buildQuery([{ status: "active" }]));
    expect(await runTenantRetention(NOW)).toEqual({ anonymised: 0 });
    lease.find.mockReturnValue(buildQuery([{ status: "ended", endDate: new Date("2029-01-01") }]));
    expect(await runTenantRetention(NOW)).toEqual({ anonymised: 0 });
    expect(tenant.updateOne).not.toHaveBeenCalled();
  });
});
