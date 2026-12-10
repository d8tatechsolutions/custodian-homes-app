/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const mocks = vi.hoisted(() => ({
  staff: vi.fn<() => Promise<string[]>>(),
  fallback: vi.fn(),
  notify: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: mocks.notify }));
vi.mock("@/lib/managed-owner", () => ({ getStaffIdsForOwner: mocks.staff }));
vi.mock("@/lib/maintenance/assignee", () => ({ ownerFallbackAssignee: mocks.fallback }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Task", () => ({ Task: getModelStubs().task }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/models/TeamMembership", () => ({ TeamMembership: getModelStubs().teamMembership }));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));

import { endTeamPlace } from "@/lib/team-leave";

const { user, property, task, managementAssignment, teamMembership } = getModelStubs();
const OWNER = makeObjectId("owner");
const MEMBER = makeObjectId("member");
const P1 = makeObjectId("p1");
const P2 = makeObjectId("p2");

beforeEach(() => {
  resetModelStubs();
  mocks.staff.mockResolvedValue([MEMBER]);
  mocks.fallback.mockReset();
  mocks.notify.mockClear();
  user.findById.mockReturnValue(buildQuery({ name: "Care Taker", role: "caretaker" }));
  property.find.mockReturnValue(buildQuery([{ _id: P1 }, { _id: P2 }]));
  managementAssignment.updateMany.mockResolvedValue({ modifiedCount: 2 });
  teamMembership.updateMany.mockResolvedValue({ modifiedCount: 1 });
  user.updateOne.mockResolvedValue({});
  task.updateOne.mockResolvedValue({});
});

describe("endTeamPlace", () => {
  it("ends every assignment on the owner's properties and the membership, keeping the account", async () => {
    task.find.mockReturnValue(buildQuery([]));
    const result = await endTeamPlace({
      ownerId: OWNER,
      memberUserId: MEMBER,
      byUserId: OWNER,
      reason: "removed",
    });

    expect(result).toEqual({ propertiesEnded: 2, tasksMoved: 0 });
    expect(managementAssignment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ principalUserId: MEMBER, propertyId: { $in: [P1, P2] } }),
      { $set: expect.objectContaining({ status: "revoked", reason: "Removed from the team" }) },
    );
    expect(teamMembership.updateMany).toHaveBeenCalledWith(
      { ownerId: OWNER, memberUserId: MEMBER, status: "active" },
      { $set: expect.objectContaining({ status: "removed" }) },
    );
    // Owner-given privileges and title are cleared; the account is never switched off.
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: MEMBER },
      { $set: { privileges: [], staffTitle: "" } },
    );
    expect(JSON.stringify(user.updateOne.mock.calls)).not.toContain("isActive");
    expect(mocks.notify).toHaveBeenCalledWith(
      MEMBER,
      expect.objectContaining({ title: "Removed from a team" }),
    );
  });

  it("moves open tasks: to the owner when nobody else covers the property, else unassigned", async () => {
    task.find.mockReturnValue(
      buildQuery([
        { _id: "t1", propertyId: P1 },
        { _id: "t2", propertyId: P2 },
      ]),
    );
    mocks.fallback
      .mockResolvedValueOnce({
        assignee: { kind: "staff", userId: OWNER, vendorId: "", name: "Owner" },
        assignedTo: OWNER,
        assignedToName: "Owner",
      })
      .mockResolvedValueOnce(null);

    const result = await endTeamPlace({
      ownerId: OWNER,
      memberUserId: MEMBER,
      byUserId: MEMBER,
      reason: "left",
    });

    expect(result.tasksMoved).toBe(2);
    expect(task.find).toHaveBeenCalledWith(
      expect.objectContaining({ assignedTo: MEMBER, status: { $nin: ["done", "cancelled"] } }),
    );
    expect(task.updateOne).toHaveBeenNthCalledWith(
      1,
      { _id: "t1", assignedTo: MEMBER },
      { $set: expect.objectContaining({ assignedTo: OWNER }) },
    );
    expect(task.updateOne).toHaveBeenNthCalledWith(
      2,
      { _id: "t2", assignedTo: MEMBER },
      { $set: { assignee: null, assignedTo: "", assignedToName: "" } },
    );
    expect(mocks.notify).toHaveBeenCalledWith(
      OWNER,
      expect.objectContaining({ title: "Someone left your team" }),
    );
  });

  it("an agent leaving one of several teams keeps the title and the other team's switches", async () => {
    task.find.mockReturnValue(buildQuery([]));
    teamMembership.find.mockReturnValue(
      buildQuery([{ ownerId: makeObjectId("owner2"), privileges: ["create_task"] }]),
    );
    await endTeamPlace({ ownerId: OWNER, memberUserId: MEMBER, byUserId: MEMBER, reason: "left" });
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: MEMBER },
      { $set: { privileges: ["create_task"] } },
    );
  });

  it("refuses someone who is not on that owner's team", async () => {
    mocks.staff.mockResolvedValue([]);
    await expect(
      endTeamPlace({ ownerId: OWNER, memberUserId: MEMBER, byUserId: OWNER, reason: "removed" }),
    ).rejects.toThrow(/not on that team/);
    expect(managementAssignment.updateMany).not.toHaveBeenCalled();
  });

  it("refuses owners and tenants", async () => {
    user.findById.mockReturnValue(buildQuery({ name: "T", role: "tenant" }));
    await expect(
      endTeamPlace({ ownerId: OWNER, memberUserId: MEMBER, byUserId: OWNER, reason: "removed" }),
    ).rejects.toThrow(/not on that team/);
  });
});
