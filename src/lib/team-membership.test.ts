/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/models/TeamMembership", () => ({ TeamMembership: getModelStubs().teamMembership }));
const indexRepair = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock("@/lib/team-index", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/team-index")>()),
  allowSeveralTeamPlaces: indexRepair,
}));

import { notifyUser } from "@/lib/notifications";
import {
  acceptTeamRequest,
  cancelTeamRequest,
  declineTeamRequest,
  getTeamOwnerId,
  sendTeamRequest,
  TeamRequestError,
} from "@/lib/team-membership";

const { user, teamMembership } = getModelStubs();
const OWNER = makeObjectId("owner");
const OTHER_OWNER = makeObjectId("other-owner");
const MEMBER = makeObjectId("member");
const REQUEST = makeObjectId("request");

function pendingRow(overrides: Record<string, unknown> = {}) {
  return {
    _id: REQUEST,
    ownerId: OWNER,
    memberUserId: MEMBER,
    role: "caretaker",
    status: "pending",
    privileges: ["manage_tenants"],
    invitedName: "",
    invitedByUserId: OWNER,
    ...overrides,
  };
}

beforeEach(() => {
  resetModelStubs();
  vi.mocked(notifyUser).mockClear();
  user.findById.mockReturnValue(buildQuery({ name: "Owner One", role: "caretaker" }));
});

describe("getTeamOwnerId", () => {
  it("prefers an accepted membership", async () => {
    teamMembership.findOne.mockReturnValue(buildQuery({ ownerId: OWNER }));
    expect(await getTeamOwnerId(MEMBER)).toBe(OWNER);
  });

  it("is empty for someone on no team", async () => {
    expect(await getTeamOwnerId(MEMBER)).toBe("");
  });
});

describe("sendTeamRequest", () => {
  const input = {
    ownerId: OWNER,
    member: { _id: MEMBER, name: "Care Taker" },
    role: "caretaker" as const,
    privileges: ["manage_tenants"],
    invitedByUserId: OWNER,
  };

  it("creates a pending request and notifies the person, changing nothing on their account", async () => {
    teamMembership.create.mockResolvedValue({ _id: REQUEST });
    const result = await sendTeamRequest(input);

    expect(result).toEqual({ id: String(REQUEST), alreadyPending: false });
    expect(teamMembership.create).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: OWNER, memberUserId: MEMBER, status: "pending" }),
    );
    expect(user.updateOne).not.toHaveBeenCalled();
    expect(notifyUser).toHaveBeenCalledWith(
      MEMBER,
      expect.objectContaining({ type: "team:request", link: "/dashboard/caretaker#team-requests" }),
    );
  });

  it("a member answers from the member dashboard", async () => {
    teamMembership.create.mockResolvedValue({ _id: REQUEST });
    await sendTeamRequest({ ...input, member: { ...input.member, role: "member" } });
    expect(notifyUser).toHaveBeenCalledWith(
      MEMBER,
      expect.objectContaining({ link: "/dashboard/member#team-requests" }),
    );
  });

  it("refuses someone already on another owner's team", async () => {
    teamMembership.find.mockReturnValue(
      buildQuery([{ ownerId: OTHER_OWNER, memberUserId: MEMBER, privileges: ["view_tenants"] }]),
    );
    await expect(sendTeamRequest(input)).rejects.toBeInstanceOf(TeamRequestError);
    expect(teamMembership.create).not.toHaveBeenCalled();
  });

  it("an agent on another owner's team may get a request (decision 2026-12-10)", async () => {
    teamMembership.find.mockReturnValue(
      buildQuery([{ ownerId: OTHER_OWNER, memberUserId: MEMBER, privileges: ["view_tenants"] }]),
    );
    user.findById.mockReturnValue(
      buildQuery({ name: "Ann", role: "caretaker", staffTitle: "agent" }),
    );
    teamMembership.create.mockResolvedValue({ _id: REQUEST });
    const result = await sendTeamRequest(input);
    expect(result).toEqual({ id: String(REQUEST), alreadyPending: false });
    expect(teamMembership.create).toHaveBeenCalled();
  });

  it("refuses someone already on this team", async () => {
    teamMembership.find.mockReturnValue(
      buildQuery([{ ownerId: OWNER, memberUserId: MEMBER, privileges: ["view_tenants"] }]),
    );
    user.findById.mockReturnValue(
      buildQuery({ name: "Ann", role: "caretaker", staffTitle: "agent" }),
    );
    await expect(sendTeamRequest(input)).rejects.toThrow(/already on your team/);
  });

  it("does not send a second request while one is open", async () => {
    teamMembership.findOne.mockReturnValueOnce(buildQuery({ _id: REQUEST })); // open request
    const result = await sendTeamRequest(input);
    expect(result).toEqual({ id: String(REQUEST), alreadyPending: true });
    expect(teamMembership.create).not.toHaveBeenCalled();
    expect(notifyUser).not.toHaveBeenCalled();
  });
});

describe("answering a request", () => {
  it("accept joins the team and applies the requested privileges", async () => {
    teamMembership.findOne
      .mockReturnValueOnce(buildQuery(pendingRow())) // the request
      .mockReturnValue(buildQuery(null)); // not on a team yet
    teamMembership.updateOne.mockResolvedValue({ modifiedCount: 1 });

    await acceptTeamRequest(String(REQUEST), MEMBER);

    expect(teamMembership.updateOne).toHaveBeenCalledWith(
      { _id: REQUEST, status: "pending" },
      { $set: expect.objectContaining({ status: "active" }) },
    );
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: MEMBER },
      { $set: expect.objectContaining({ privileges: ["manage_tenants"] }) },
    );
    expect(notifyUser).toHaveBeenCalledWith(
      OWNER,
      expect.objectContaining({ type: "team:request-decided", title: "Team request accepted" }),
    );
  });

  it("a member who accepts takes the team role (decision 2026-12-03)", async () => {
    user.findById.mockReturnValue(buildQuery({ name: "Amina", role: "member" }));
    teamMembership.findOne
      .mockReturnValueOnce(buildQuery(pendingRow()))
      .mockReturnValue(buildQuery(null));
    teamMembership.updateOne.mockResolvedValue({ modifiedCount: 1 });

    await acceptTeamRequest(String(REQUEST), MEMBER);

    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: MEMBER },
      { $set: expect.objectContaining({ role: "caretaker", privileges: ["manage_tenants"] }) },
    );
  });

  it("an owner or broker account can't be pulled onto a team by an old request", async () => {
    user.findById.mockReturnValue(buildQuery({ name: "O", role: "admin" }));
    teamMembership.findOne.mockReturnValueOnce(buildQuery(pendingRow()));
    await expect(acceptTeamRequest(String(REQUEST), MEMBER)).rejects.toThrow(/no longer open/);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("accept is refused while the person works on another owner's team", async () => {
    teamMembership.findOne.mockReturnValueOnce(buildQuery(pendingRow()));
    teamMembership.find.mockReturnValue(
      buildQuery([{ ownerId: OTHER_OWNER, memberUserId: MEMBER, privileges: ["view_tenants"] }]),
    );
    await expect(acceptTeamRequest(String(REQUEST), MEMBER)).rejects.toThrow(/another owner/);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("an agent joins a second team, and each owner keeps their own switches", async () => {
    user.findById.mockReturnValue(
      buildQuery({
        name: "Ann",
        role: "caretaker",
        staffTitle: "agent",
        privileges: ["view_tenants"],
      }),
    );
    teamMembership.findOne
      .mockReturnValueOnce(buildQuery(pendingRow())) // the request
      .mockReturnValueOnce(buildQuery({ _id: "place-1" })); // the existing place
    teamMembership.find
      .mockReturnValueOnce(
        buildQuery([{ ownerId: OTHER_OWNER, memberUserId: MEMBER, privileges: ["view_tenants"] }]),
      )
      .mockReturnValueOnce(
        buildQuery([{ ownerId: OTHER_OWNER, memberUserId: MEMBER, privileges: ["view_tenants"] }]),
      )
      .mockReturnValueOnce(
        buildQuery([{ privileges: ["view_tenants"] }, { privileges: ["manage_tenants"] }]),
      );
    teamMembership.updateOne.mockResolvedValue({ modifiedCount: 1 });

    await acceptTeamRequest(String(REQUEST), MEMBER);

    expect(teamMembership.updateOne).toHaveBeenCalledWith(
      { _id: "place-1" },
      { $set: { privileges: ["view_tenants"] } },
    );
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: MEMBER },
      { $set: expect.objectContaining({ privileges: ["view_tenants", "manage_tenants"] }) },
    );
  });

  it("repairs the old one-team index once and joins (old and new deployments side by side)", async () => {
    user.findById.mockReturnValue(
      buildQuery({ name: "Ann", role: "caretaker", staffTitle: "agent", privileges: [] }),
    );
    teamMembership.findOne
      .mockReturnValueOnce(buildQuery(pendingRow()))
      .mockReturnValueOnce(buildQuery({ _id: "place-1" }));
    teamMembership.find.mockReturnValue(
      buildQuery([{ ownerId: OTHER_OWNER, memberUserId: MEMBER, privileges: [] }]),
    );
    teamMembership.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 }) // keep current switches
      .mockRejectedValueOnce({ code: 11000, keyPattern: { memberUserId: 1 } })
      .mockResolvedValue({ modifiedCount: 1 });
    indexRepair.mockClear();

    await acceptTeamRequest(String(REQUEST), MEMBER);

    expect(indexRepair).toHaveBeenCalledWith({ force: true });
    expect(teamMembership.updateOne).toHaveBeenCalledWith(
      { _id: REQUEST, status: "pending" },
      { $set: expect.objectContaining({ status: "active" }) },
    );
    expect(notifyUser).toHaveBeenCalledWith(
      OWNER,
      expect.objectContaining({ title: "Team request accepted" }),
    );
  });

  it("only the invited person can answer", async () => {
    teamMembership.findOne.mockReturnValue(buildQuery(null));
    await expect(declineTeamRequest(String(REQUEST), makeObjectId("someone"))).rejects.toThrow(
      /no longer open/,
    );
  });

  it("decline closes the request and tells the owner", async () => {
    teamMembership.findOne.mockReturnValueOnce(buildQuery(pendingRow()));
    teamMembership.updateOne.mockResolvedValue({ modifiedCount: 1 });
    await declineTeamRequest(String(REQUEST), MEMBER);
    expect(teamMembership.updateOne).toHaveBeenCalledWith(
      { _id: REQUEST, status: "pending" },
      { $set: expect.objectContaining({ status: "declined" }) },
    );
    expect(notifyUser).toHaveBeenCalledWith(
      OWNER,
      expect.objectContaining({ title: "Team request declined" }),
    );
  });

  it("cancel only works on an open request of that owner", async () => {
    teamMembership.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(cancelTeamRequest(String(REQUEST), OWNER)).rejects.toThrow(/no longer open/);
  });
});
