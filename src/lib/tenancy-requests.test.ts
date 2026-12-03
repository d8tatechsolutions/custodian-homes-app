/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/tenant-account", () => ({ linkTenantRecords: vi.fn().mockResolvedValue(1) }));
vi.mock("@/lib/account-role", () => ({ becomeTenant: vi.fn().mockResolvedValue(true) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/TenancyRequest", async () => {
  const { createModelStub } = await import("@/test/utils/model-mocks");
  return { TenancyRequest: createModelStub() };
});

import { becomeTenant } from "@/lib/account-role";
import { notifyUser } from "@/lib/notifications";
import {
  acceptTenancyRequest,
  declineTenancyRequest,
  sendTenancyRequest,
  TenancyRequestError,
} from "@/lib/tenancy-requests";
import { linkTenantRecords } from "@/lib/tenant-account";
import { TenancyRequest } from "@/models/TenancyRequest";

const tenancyRequest = TenancyRequest as unknown as ReturnType<
  typeof import("@/test/utils/model-mocks").createModelStub
>;

const { user, tenant, property } = getModelStubs();
const input = {
  tenantId: "t1",
  propertyId: "p1",
  ownerId: "o1",
  memberUserId: "m1",
  invitedByUserId: "o1",
};
const pending = { _id: "r1", ...input, status: "pending" };

beforeEach(() => {
  resetModelStubs();
  for (const fn of Object.values(tenancyRequest)) fn.mockReset();
  vi.mocked(notifyUser).mockClear();
  vi.mocked(linkTenantRecords).mockClear();
  vi.mocked(becomeTenant).mockClear();
  tenancyRequest.findOne.mockReturnValue(buildQuery(null));
  tenancyRequest.updateOne.mockResolvedValue({ modifiedCount: 1 });
  property.findById.mockReturnValue(buildQuery({ title: "Sunrise Apartments" }));
});

describe("sendTenancyRequest", () => {
  it("creates one pending invitation and tells the member; nothing is linked", async () => {
    tenancyRequest.create.mockResolvedValue({ _id: "r1" });
    expect(await sendTenancyRequest(input)).toEqual({ id: "r1", alreadyPending: false });
    expect(linkTenantRecords).not.toHaveBeenCalled();
    expect(notifyUser).toHaveBeenCalledWith(
      "m1",
      expect.objectContaining({ type: "tenancy:request", link: "/dashboard/member" }),
    );
  });

  it("keeps the open invitation instead of sending a second one", async () => {
    tenancyRequest.findOne.mockReturnValue(buildQuery({ _id: "r1", memberUserId: "m1" }));
    expect(await sendTenancyRequest(input)).toEqual({ id: "r1", alreadyPending: true });
    expect(tenancyRequest.create).not.toHaveBeenCalled();
    expect(notifyUser).not.toHaveBeenCalled();
  });
});

describe("answering", () => {
  it("accept links the record and makes the member a tenant", async () => {
    tenancyRequest.findOne.mockReturnValue(buildQuery(pending));
    user.findById.mockReturnValue(buildQuery({ name: "Amina", role: "member", isActive: true }));
    tenant.findOne.mockReturnValue(buildQuery({ userId: "" }));

    await acceptTenancyRequest("r1", "m1");

    expect(tenancyRequest.updateOne).toHaveBeenCalledWith(
      { _id: "r1", status: "pending" },
      { $set: expect.objectContaining({ status: "accepted" }) },
    );
    expect(linkTenantRecords).toHaveBeenCalledWith({ _id: "t1" }, "m1");
    expect(becomeTenant).toHaveBeenCalledWith("m1");
    expect(notifyUser).toHaveBeenCalledWith(
      "o1",
      expect.objectContaining({ type: "tenancy:request-decided" }),
    );
  });

  it("a record already linked to someone else closes the invitation", async () => {
    tenancyRequest.findOne.mockReturnValue(buildQuery(pending));
    user.findById.mockReturnValue(buildQuery({ name: "Amina", role: "member", isActive: true }));
    tenant.findOne.mockReturnValue(buildQuery({ userId: "someone-else" }));
    await expect(acceptTenancyRequest("r1", "m1")).rejects.toBeInstanceOf(TenancyRequestError);
    expect(linkTenantRecords).not.toHaveBeenCalled();
  });

  it("a staff account can't take a tenancy through an old invitation", async () => {
    tenancyRequest.findOne.mockReturnValue(buildQuery(pending));
    user.findById.mockReturnValue(buildQuery({ name: "C", role: "caretaker", isActive: true }));
    await expect(acceptTenancyRequest("r1", "m1")).rejects.toThrow(/no longer open/);
    expect(becomeTenant).not.toHaveBeenCalled();
  });

  it("only the invited member can answer", async () => {
    await expect(declineTenancyRequest("r1", "intruder")).rejects.toThrow(/no longer open/);
    expect(tenancyRequest.findOne).toHaveBeenCalledWith({
      _id: "r1",
      memberUserId: "intruder",
      status: "pending",
    });
  });

  it("two accepts at once: only the first one links", async () => {
    tenancyRequest.findOne.mockReturnValue(buildQuery(pending));
    user.findById.mockReturnValue(buildQuery({ name: "Amina", role: "member", isActive: true }));
    tenant.findOne.mockReturnValue(buildQuery({ userId: "" }));
    tenancyRequest.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(acceptTenancyRequest("r1", "m1")).rejects.toThrow(/no longer open/);
    expect(linkTenantRecords).not.toHaveBeenCalled();
  });
});
