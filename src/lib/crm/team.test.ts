/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const mocks = vi.hoisted(() => ({ owners: vi.fn<() => Promise<string[]>>() }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/audit-records", () => ({ recordAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/team-privileges", () => ({ getTeamOwnerIds: mocks.owners }));
vi.mock("@/lib/team-membership", () => ({ getTeamMemberIds: vi.fn().mockResolvedValue([]) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { setTeamTitle } from "@/lib/crm/team";

const { user } = getModelStubs();
const DEV = makeObjectId("developer");
const MEMBER = makeObjectId("member");

beforeEach(() => {
  resetModelStubs();
  user.updateOne.mockResolvedValue({});
  user.findById.mockReturnValue(
    buildQuery({ _id: MEMBER, role: "caretaker", isActive: true, staffTitle: "agent" }),
  );
});

describe("setTeamTitle and agents on several teams (decision 2026-12-10)", () => {
  it("refuses a sales title for an agent on several owners' teams", async () => {
    mocks.owners.mockResolvedValue([DEV, makeObjectId("owner2")]);
    await expect(
      setTeamTitle({ developerId: DEV, memberId: MEMBER, title: "sales" }),
    ).rejects.toThrow(/several owners' teams/);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("refuses someone on another owner's team only", async () => {
    mocks.owners.mockResolvedValue([makeObjectId("owner2")]);
    await expect(
      setTeamTitle({ developerId: DEV, memberId: MEMBER, title: "agent" }),
    ).rejects.toThrow(/not on your team/);
  });

  it("keeps the agent title on several teams", async () => {
    mocks.owners.mockResolvedValue([DEV, makeObjectId("owner2")]);
    await setTeamTitle({ developerId: DEV, memberId: MEMBER, title: "agent" }).catch(() => null);
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: MEMBER },
      { $set: { staffTitle: "agent", salesPermissions: [] } },
    );
  });
});
