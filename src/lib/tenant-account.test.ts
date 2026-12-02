import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));

import { linkTenantRecords, occupantIdFor } from "@/lib/tenant-account";

const { tenant, unit } = getModelStubs();
const RECORD = makeObjectId("tenant-record");
const ACCOUNT = makeObjectId("account");

beforeEach(() => {
  resetModelStubs();
});

describe("tenants without accounts (decision 2026-12-02)", () => {
  it("occupies units under the account, or the record id when there is none", () => {
    expect(occupantIdFor({ _id: RECORD, userId: ACCOUNT })).toBe(String(ACCOUNT));
    expect(occupantIdFor({ _id: RECORD, userId: "" })).toBe(String(RECORD));
  });

  it("linking sets the account and moves units held under the record id", async () => {
    tenant.find.mockReturnValue(buildQuery([{ _id: RECORD, userId: "" }]));
    tenant.updateMany.mockResolvedValue({ modifiedCount: 1 });
    unit.updateMany.mockResolvedValue({ modifiedCount: 1 });

    const linked = await linkTenantRecords({ email: "a@home.co", userId: "" }, String(ACCOUNT));

    expect(linked).toBe(1);
    expect(tenant.updateMany).toHaveBeenCalledWith(
      { _id: { $in: [RECORD] } },
      { $set: { userId: String(ACCOUNT), noAccount: false } },
    );
    // The account is added before the record id is removed, so the unit stays occupied.
    expect(unit.updateMany.mock.calls).toEqual([
      [{ tenantId: String(RECORD) }, { $addToSet: { tenantId: String(ACCOUNT) } }],
      [{ tenantId: String(RECORD) }, { $pull: { tenantId: String(RECORD) } }],
    ]);
  });

  it("does nothing without an account id or matching records", async () => {
    expect(await linkTenantRecords({ email: "a@home.co" }, "")).toBe(0);
    tenant.find.mockReturnValue(buildQuery([]));
    expect(await linkTenantRecords({ email: "a@home.co" }, String(ACCOUNT))).toBe(0);
    expect(tenant.updateMany).not.toHaveBeenCalled();
    expect(unit.updateMany).not.toHaveBeenCalled();
  });
});
