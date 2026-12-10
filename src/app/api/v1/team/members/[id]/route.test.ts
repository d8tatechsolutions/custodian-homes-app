/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, withParams } from "@/test/utils/api-request";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const mocks = vi.hoisted(() => ({
  session: null as null | { userId: string; role: string },
  end: vi.fn(),
  teamOwner: vi.fn<() => Promise<string>>(),
  teamOwners: vi.fn<() => Promise<string[]>>(),
}));
vi.mock("@/lib/auth-scope", () => ({ authenticateSession: async () => mocks.session }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/audit", () => ({ writeAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/team-leave", () => ({ endTeamPlace: mocks.end }));
vi.mock("@/lib/team-membership", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/team-membership")>()),
  getTeamOwnerId: mocks.teamOwner,
  getTeamOwnerIds: mocks.teamOwners,
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { POST as LEAVE } from "@/app/api/v1/team/leave/route";
import { DELETE } from "@/app/api/v1/team/members/[id]/route";
import { TeamRequestError } from "@/lib/team-membership";

const { user } = getModelStubs();
const OWNER = makeObjectId("owner");
const MEMBER = makeObjectId("member");
const CUSTODIAN = makeObjectId("custodian");

function remove(id = MEMBER) {
  return DELETE(buildRequest(`/api/v1/team/members/${id}`, { method: "DELETE" }), withParams(id));
}

beforeEach(() => {
  resetModelStubs();
  mocks.session = null;
  mocks.end.mockReset().mockResolvedValue({ propertiesEnded: 1, tasksMoved: 0 });
  mocks.teamOwner.mockReset().mockResolvedValue(OWNER);
  mocks.teamOwners.mockReset().mockResolvedValue([OWNER]);
});

describe("DELETE /api/v1/team/members/[id]", () => {
  it("401 when signed out", async () => {
    expect((await remove()).status).toBe(401);
  });

  it("404 for a bad id", async () => {
    mocks.session = { userId: OWNER, role: "admin" };
    expect((await remove("nope")).status).toBe(404);
  });

  it("an owner removes someone from their own team", async () => {
    mocks.session = { userId: OWNER, role: "admin" };
    user.findById.mockReturnValue(buildQuery({ role: "caretaker" }));
    const res = await remove();
    expect(res.status).toBe(200);
    expect(mocks.end).toHaveBeenCalledWith({
      ownerId: OWNER,
      memberUserId: MEMBER,
      byUserId: OWNER,
      reason: "removed",
    });
  });

  it("someone not on the owner's team gives 404", async () => {
    mocks.session = { userId: OWNER, role: "admin" };
    user.findById.mockReturnValue(buildQuery({ role: "caretaker" }));
    mocks.end.mockRejectedValue(new TeamRequestError("This person is not on that team.", 404));
    expect((await remove()).status).toBe(404);
  });

  it("a custodian without 'assign privileges' cannot remove anyone", async () => {
    mocks.session = { userId: CUSTODIAN, role: "custodian" };
    user.findById
      .mockReturnValueOnce(buildQuery({ role: "caretaker" }))
      .mockReturnValueOnce(buildQuery({ privileges: [] }));
    expect((await remove()).status).toBe(403);
    expect(mocks.end).not.toHaveBeenCalled();
  });

  it("a privileged custodian removes a caretaker on their owner's team, not a custodian", async () => {
    mocks.session = { userId: CUSTODIAN, role: "custodian" };
    user.findById
      .mockReturnValueOnce(buildQuery({ role: "caretaker" }))
      .mockReturnValueOnce(buildQuery({ privileges: ["assign_privileges"] }));
    expect((await remove()).status).toBe(200);
    expect(mocks.end).toHaveBeenCalledWith(expect.objectContaining({ ownerId: OWNER }));

    mocks.end.mockClear();
    user.findById
      .mockReturnValueOnce(buildQuery({ role: "custodian" }))
      .mockReturnValueOnce(buildQuery({ privileges: ["assign_privileges"] }));
    expect((await remove()).status).toBe(403);
    expect(mocks.end).not.toHaveBeenCalled();
  });

  it("tenants and caretakers cannot remove people", async () => {
    user.findById.mockReturnValue(buildQuery({ role: "caretaker" }));
    for (const role of ["tenant", "caretaker"]) {
      mocks.session = { userId: makeObjectId(role), role };
      expect((await remove()).status).toBe(403);
    }
  });
});

describe("POST /api/v1/team/leave", () => {
  const leave = () => LEAVE(buildRequest("/api/v1/team/leave", { method: "POST" }));

  it("a caretaker leaves their team", async () => {
    mocks.session = { userId: MEMBER, role: "caretaker" };
    expect((await leave()).status).toBe(200);
    expect(mocks.end).toHaveBeenCalledWith({
      ownerId: OWNER,
      memberUserId: MEMBER,
      byUserId: MEMBER,
      reason: "left",
    });
  });

  it("404 when not on a team", async () => {
    mocks.session = { userId: MEMBER, role: "custodian" };
    mocks.teamOwner.mockResolvedValue("");
    mocks.teamOwners.mockResolvedValue([]);
    expect((await leave()).status).toBe(404);
  });

  it("an agent on several teams must choose, then leaves only that team", async () => {
    mocks.session = { userId: MEMBER, role: "caretaker" };
    const SECOND = makeObjectId("owner2");
    mocks.teamOwners.mockResolvedValue([OWNER, SECOND]);
    expect((await leave()).status).toBe(400);
    expect(mocks.end).not.toHaveBeenCalled();

    const chosen = await LEAVE(
      buildRequest("/api/v1/team/leave", { method: "POST", body: { ownerId: SECOND } }),
    );
    expect(chosen.status).toBe(200);
    expect(mocks.end).toHaveBeenCalledWith(expect.objectContaining({ ownerId: SECOND }));

    const other = await LEAVE(
      buildRequest("/api/v1/team/leave", {
        method: "POST",
        body: { ownerId: makeObjectId("stranger") },
      }),
    );
    expect(other.status).toBe(404);
  });

  it("owners and tenants have no team to leave", async () => {
    mocks.session = { userId: OWNER, role: "admin" };
    expect((await leave()).status).toBe(403);
  });
});
