/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));

import {
  becomeTenant,
  hasActiveTenancy,
  returnToMemberIfNoTenancy,
  settleAccountRole,
} from "@/lib/account-role";

const { user, tenant, lease, unit } = getModelStubs();

beforeEach(() => {
  resetModelStubs();
  tenant.find.mockReturnValue(buildQuery([{ _id: "t1" }]));
  lease.exists.mockResolvedValue(null);
  unit.exists.mockResolvedValue(null);
  user.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("member ⇄ tenant (decision 2026-12-03)", () => {
  it("a member becomes a tenant; nobody else's role is touched", async () => {
    expect(await becomeTenant("u1")).toBe(true);
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: "u1", role: "member" },
      { $set: { role: "tenant" } },
    );
  });

  it("a tenant with an active lease stays a tenant", async () => {
    lease.exists.mockResolvedValue({ _id: "l1" });
    expect(await hasActiveTenancy("u1")).toBe(true);
    expect(await returnToMemberIfNoTenancy("u1")).toBe(false);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("a tenant still holding a unit stays a tenant", async () => {
    unit.exists.mockResolvedValue({ _id: "unit-1" });
    expect(await returnToMemberIfNoTenancy("u1")).toBe(false);
    expect(unit.exists).toHaveBeenCalledWith({ tenantId: { $in: ["u1", "t1"] }, deletedAt: null });
  });

  it("with nothing left, the tenant goes back to member (only if still a tenant)", async () => {
    expect(await returnToMemberIfNoTenancy("u1")).toBe(true);
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: "u1", role: "tenant" },
      { $set: { role: "member" } },
    );
  });

  it("settling never throws: the move-out is already saved", async () => {
    user.updateOne.mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(settleAccountRole("u1")).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
