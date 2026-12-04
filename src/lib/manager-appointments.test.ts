/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { evaluatePolicy, MANAGER_PERMISSIONS } from "@/lib/authorization-policy";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/managed-owner", () => ({ getStaffIdsForOwner: vi.fn() }));
vi.mock("@/lib/maintenance/assignee", () => ({
  ownerFallbackAssignee: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Task", () => ({ Task: getModelStubs().task }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/models/ManagerAppointment", async () => {
  const { createModelStub } = await import("@/test/utils/model-mocks");
  return { ManagerAppointment: createModelStub(), RENT_PAYEES: ["owner", "manager"] };
});

import { getStaffIdsForOwner } from "@/lib/managed-owner";
import {
  AppointmentError,
  acceptAppointment,
  appointManager,
  endAppointment,
  rentPayeeUserId,
} from "@/lib/manager-appointments";
import { ManagerAppointment } from "@/models/ManagerAppointment";

const appointment = ManagerAppointment as unknown as ReturnType<
  typeof import("@/test/utils/model-mocks").createModelStub
>;
const { user, property, managementAssignment, task } = getModelStubs();

const managerAccount = {
  name: "Prime Managers",
  role: "admin",
  accountType: "manager",
  isActive: true,
  isVerified: true,
};
const input = {
  ownerId: "owner-1",
  propertyId: "prop-1",
  managerUserId: "mgr-1",
  feePercent: 8,
  rentTo: "owner" as const,
  invitedByUserId: "owner-1",
};
const pendingRow = { _id: "ap-1", ...input, status: "pending", createdAt: new Date() };

beforeEach(() => {
  resetModelStubs();
  for (const fn of Object.values(appointment)) fn.mockReset();
  property.findById.mockReturnValue(buildQuery({ ownerId: "owner-1", title: "Sunrise" }));
  user.findById.mockReturnValue(buildQuery(managerAccount));
  appointment.updateOne.mockResolvedValue({ modifiedCount: 1 });
  task.find.mockReturnValue(buildQuery([]));
  vi.mocked(getStaffIdsForOwner).mockResolvedValue([]);
});

describe("appointing a manager (decision 2026-12-03)", () => {
  it("creates a pending request; nothing is granted yet", async () => {
    appointment.create.mockResolvedValue({ _id: "ap-1" });
    expect(await appointManager(input)).toEqual({ id: "ap-1" });
    expect(appointment.create).toHaveBeenCalledWith(expect.objectContaining({ status: "pending" }));
    expect(managementAssignment.create).not.toHaveBeenCalled();
  });

  it("only the property's owner can appoint", async () => {
    property.findById.mockReturnValue(buildQuery({ ownerId: "someone-else" }));
    await expect(appointManager(input)).rejects.toThrow(/not found/i);
  });

  it.each([
    { role: "admin", accountType: "owner" },
    { role: "admin", accountType: "developer" },
    { role: "caretaker", accountType: "owner" },
    { role: "member" },
  ])("refuses an account that is not a property manager (%o)", async (account) => {
    user.findById.mockReturnValue(buildQuery({ ...managerAccount, ...account }));
    await expect(appointManager(input)).rejects.toBeInstanceOf(AppointmentError);
  });

  it("one manager per property", async () => {
    appointment.create.mockRejectedValue(Object.assign(new Error("dup"), { code: 11000 }));
    await expect(appointManager(input)).rejects.toThrow(/already has a manager/);
  });
});

describe("accepting", () => {
  it("opens owner-level access limited to the manager's permissions", async () => {
    appointment.findOne.mockReturnValue(buildQuery(pendingRow));
    managementAssignment.create.mockResolvedValue({ _id: "as-1" });

    await acceptAppointment("ap-1", "mgr-1");

    expect(managementAssignment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        principalUserId: "mgr-1",
        accessRole: "admin",
        propertyId: "prop-1",
        status: "active",
        permissions: MANAGER_PERMISSIONS,
      }),
    );
  });

  it("two clicks never open two access records", async () => {
    appointment.findOne.mockReturnValue(buildQuery(pendingRow));
    appointment.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(acceptAppointment("ap-1", "mgr-1")).rejects.toThrow(/no longer open/);
    expect(managementAssignment.create).not.toHaveBeenCalled();
  });
});

describe("what a manager may do on someone else's property", () => {
  const actor = { userId: "mgr-1", role: "admin" as const, isActive: true };
  const assignments = [
    {
      principalUserId: "mgr-1",
      accessRole: "admin" as const,
      scopeType: "property" as const,
      propertyId: "prop-1",
      permissions: MANAGER_PERMISSIONS,
      status: "active",
    },
  ];
  const resource = { propertyId: "prop-1", ownerId: "owner-1" };

  it.each(["tenant:manage", "invoice:manage", "lease:manage", "task:manage", "custodian:manage"])(
    "can %s",
    (action) => {
      expect(
        evaluatePolicy({ actor, action: action as never, resource, assignments }).allowed,
      ).toBe(true);
    },
  );

  it.each(["property:delete", "ownership:manage", "broker:authorize", "broker:agreement:manage"])(
    "cannot %s",
    (action) => {
      expect(
        evaluatePolicy({ actor, action: action as never, resource, assignments }).allowed,
      ).toBe(false);
    },
  );
});

describe("ending", () => {
  it("ends the manager's access and their own team's, not the owner's staff", async () => {
    appointment.findOne.mockReturnValue(buildQuery({ ...pendingRow, status: "active" }));
    vi.mocked(getStaffIdsForOwner).mockImplementation(async (ownerId, role) => {
      if (ownerId === "mgr-1") return role === "caretaker" ? ["mgr-care", "shared"] : [];
      return role === "caretaker" ? ["owner-care", "shared"] : [];
    });
    managementAssignment.updateMany.mockResolvedValue({ modifiedCount: 2 });

    await endAppointment({ id: "ap-1", ownerId: "owner-1", byUserId: "owner-1" });

    const [filter] = managementAssignment.updateMany.mock.calls[0];
    expect(filter.propertyId).toBe("prop-1");
    expect(filter.principalUserId.$in.sort()).toEqual(["mgr-1", "mgr-care"]);
  });

  it("only the owner can end it", async () => {
    appointment.findOne.mockReturnValue(buildQuery(null));
    await expect(
      endAppointment({ id: "ap-1", ownerId: "mgr-1", byUserId: "mgr-1" }),
    ).rejects.toThrow(/no longer open/);
    expect(appointment.findOne).toHaveBeenCalledWith({
      _id: "ap-1",
      ownerId: "mgr-1",
      status: "active",
    });
  });
});

describe("where rent is paid", () => {
  it("the manager's account when the owner chose so", async () => {
    appointment.findOne.mockReturnValue(
      buildQuery({ ...pendingRow, status: "active", rentTo: "manager" }),
    );
    expect(await rentPayeeUserId("prop-1", "owner-1")).toBe("mgr-1");
  });

  it("the owner's account otherwise", async () => {
    appointment.findOne.mockReturnValue(buildQuery(null));
    expect(await rentPayeeUserId("prop-1", "owner-1")).toBe("owner-1");
  });
});
