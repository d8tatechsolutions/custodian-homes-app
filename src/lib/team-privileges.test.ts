/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const mocks = vi.hoisted(() => ({ managedOwner: vi.fn() }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/managed-owner", () => ({ getManagedOwnerId: mocks.managedOwner }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/TeamMembership", () => ({ TeamMembership: getModelStubs().teamMembership }));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));

import {
  caretakerPrivilegesOn,
  getTeamOwnerIds,
  keepCurrentTeamPrivileges,
  maySeveralTeams,
  setTeamPrivileges,
  teamPrivilegesFor,
  teamPropertyIds,
  unionPrivileges,
} from "@/lib/team-privileges";

const { user, property, teamMembership, managerAppointment } = getModelStubs();
const A = makeObjectId("ownerA");
const B = makeObjectId("ownerB");
const AGENT = makeObjectId("agent");
const PA = makeObjectId("pa");
const PB = makeObjectId("pb");

const twoTeams = [
  { ownerId: A, memberUserId: AGENT, privileges: ["create_task"] },
  { ownerId: B, memberUserId: AGENT, privileges: ["record_payment", "create_task"] },
];

beforeEach(() => {
  resetModelStubs();
  mocks.managedOwner.mockReset();
  user.updateOne.mockResolvedValue({});
  teamMembership.updateOne.mockResolvedValue({});
  teamMembership.create.mockResolvedValue({});
});

describe("maySeveralTeams", () => {
  it("allows only caretakers with the Agent title", () => {
    expect(maySeveralTeams({ role: "caretaker", staffTitle: "agent" })).toBe(true);
    expect(maySeveralTeams({ role: "caretaker", staffTitle: null })).toBe(false);
    expect(maySeveralTeams({ role: "custodian", staffTitle: "agent" })).toBe(false);
    expect(maySeveralTeams(null)).toBe(false);
  });
});

describe("getTeamOwnerIds", () => {
  it("lists every team owner, oldest place first", async () => {
    teamMembership.find.mockReturnValue(buildQuery(twoTeams));
    expect(await getTeamOwnerIds(AGENT)).toEqual([A, B]);
  });

  it("falls back to the owner of assigned properties for older accounts", async () => {
    mocks.managedOwner.mockResolvedValue(A);
    expect(await getTeamOwnerIds(AGENT)).toEqual([A]);
    mocks.managedOwner.mockResolvedValue("");
    expect(await getTeamOwnerIds(AGENT)).toEqual([]);
  });
});

describe("teamPropertyIds", () => {
  it("includes the owner's properties and those they run as a manager", async () => {
    property.find.mockReturnValue(buildQuery([{ _id: PA }]));
    managerAppointment.find.mockReturnValue(buildQuery([{ propertyId: PB }, { propertyId: PA }]));
    expect(await teamPropertyIds(A)).toEqual([PA, PB]);
    expect(await teamPropertyIds("")).toEqual([]);
  });
});

describe("caretakerPrivilegesOn", () => {
  it("uses the account's switches on one team", async () => {
    teamMembership.find.mockReturnValue(buildQuery([twoTeams[0]]));
    expect(await caretakerPrivilegesOn(AGENT, PB, ["x"])).toEqual(["x"]);
  });

  it("uses the switches of the owner whose property it is", async () => {
    teamMembership.find.mockReturnValue(buildQuery(twoTeams));
    property.findById.mockReturnValue(buildQuery({ ownerId: B }));
    expect(await caretakerPrivilegesOn(AGENT, PB, ["all"])).toEqual([
      "record_payment",
      "create_task",
    ]);
  });

  it("uses the appointed manager's team when the owner has no place", async () => {
    teamMembership.find.mockReturnValue(buildQuery(twoTeams));
    property.findById.mockReturnValue(buildQuery({ ownerId: makeObjectId("other") }));
    managerAppointment.findOne.mockReturnValue(buildQuery({ managerUserId: A }));
    expect(await caretakerPrivilegesOn(AGENT, PB, ["all"])).toEqual(["create_task"]);
  });

  it("gives nothing on a property no team covers", async () => {
    teamMembership.find.mockReturnValue(buildQuery(twoTeams));
    property.findById.mockReturnValue(buildQuery({ ownerId: makeObjectId("other") }));
    expect(await caretakerPrivilegesOn(AGENT, PB, ["all"])).toEqual([]);
  });
});

describe("unionPrivileges and teamPrivilegesFor", () => {
  it("joins switches without repeats", () => {
    expect(unionPrivileges(twoTeams)).toEqual(["create_task", "record_payment"]);
  });

  it("returns an owner's switches only for people on several teams", async () => {
    const solo = makeObjectId("solo");
    teamMembership.find.mockReturnValue(
      buildQuery([...twoTeams, { ownerId: B, memberUserId: solo, privileges: ["y"] }]),
    );
    const map = await teamPrivilegesFor([AGENT, solo], [B]);
    expect(map.get(AGENT)).toEqual(["record_payment", "create_task"]);
    expect(map.has(solo)).toBe(false);
  });
});

describe("keepCurrentTeamPrivileges", () => {
  it("writes the current switches onto the existing place", async () => {
    teamMembership.find.mockReturnValue(buildQuery([twoTeams[0]]));
    teamMembership.findOne.mockReturnValue(buildQuery({ _id: "m1" }));
    await keepCurrentTeamPrivileges(AGENT, ["create_task", "view_tenants"]);
    expect(teamMembership.updateOne).toHaveBeenCalledWith(
      { _id: "m1" },
      { $set: { privileges: ["create_task", "view_tenants"] } },
    );
  });

  it("opens a place for an older account with assignments only", async () => {
    mocks.managedOwner.mockResolvedValue(A);
    await keepCurrentTeamPrivileges(AGENT, ["create_task"]);
    expect(teamMembership.create).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: A,
        memberUserId: AGENT,
        status: "active",
        privileges: ["create_task"],
      }),
    );
  });
});

describe("setTeamPrivileges", () => {
  it("changes the account's switches on one team", async () => {
    teamMembership.find.mockReturnValue(buildQuery([twoTeams[0]]));
    const result = await setTeamPrivileges({ memberUserId: AGENT, ownerId: A, privileges: ["z"] });
    expect(result).toEqual({ severalTeams: false, accountPrivileges: ["z"], propertyIds: [] });
    expect(user.updateOne).toHaveBeenCalledWith({ _id: AGENT }, { $set: { privileges: ["z"] } });
  });

  it("on several teams changes that owner's place and keeps the union on the account", async () => {
    teamMembership.find.mockReturnValue(buildQuery(twoTeams));
    property.find.mockReturnValue(buildQuery([{ _id: PA }]));
    const result = await setTeamPrivileges({
      memberUserId: AGENT,
      ownerId: A,
      privileges: ["create_task"],
    });
    expect(teamMembership.updateOne).toHaveBeenCalledWith(
      { ownerId: A, memberUserId: AGENT, status: "active" },
      { $set: { privileges: ["create_task"] } },
    );
    expect(result).toEqual({
      severalTeams: true,
      accountPrivileges: ["create_task", "record_payment"],
      propertyIds: [PA],
    });
  });
});
