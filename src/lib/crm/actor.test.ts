/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery } from "@/test/utils/model-mocks";

const mocks = vi.hoisted(() => ({
  userFindById: vi.fn(),
  brokerFind: vi.fn(),
  getTeamOwnerId: vi.fn(),
}));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/User", () => ({ User: { findById: mocks.userFindById } }));
vi.mock("@/models/Development", () => ({ DevelopmentBroker: { find: mocks.brokerFind } }));
vi.mock("@/lib/team-membership", () => ({ getTeamOwnerId: mocks.getTeamOwnerId }));

import { can, resolveCrmActor, seesMoney } from "@/lib/crm/actor";

const DEV = "64b000000000000000000001";
const STAFF = "64b000000000000000000002";
const BROKER = "64b000000000000000000003";

describe("resolveCrmActor (CRM, decision 2026-12-10)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a developer account may do everything", async () => {
    mocks.userFindById.mockReturnValue(
      buildQuery({ _id: DEV, role: "admin", accountType: "developer", isActive: true }),
    );
    const actor = await resolveCrmActor(DEV);
    expect(actor?.kind).toBe("developer");
    expect(actor && can(actor, "periods_close")).toBe(true);
    expect(actor && seesMoney(actor)).toBe(true);
  });

  it("an ordinary owner is not in the sales system", async () => {
    mocks.userFindById.mockReturnValue(
      buildQuery({ _id: DEV, role: "admin", accountType: "owner", isActive: true }),
    );
    expect(await resolveCrmActor(DEV)).toBeNull();
  });

  it("sales staff act for their developer with only their switched-on permissions", async () => {
    mocks.userFindById
      .mockReturnValueOnce(
        buildQuery({
          _id: STAFF,
          role: "caretaker",
          isActive: true,
          staffTitle: "sales",
          salesPermissions: ["leads_work", "units_hold", "made_up"],
        }),
      )
      .mockReturnValueOnce(
        buildQuery({ _id: DEV, role: "admin", accountType: "developer", isActive: true }),
      );
    mocks.getTeamOwnerId.mockResolvedValue(DEV);
    const actor = await resolveCrmActor(STAFF);
    expect(actor).toMatchObject({ kind: "staff", developerId: DEV, title: "sales" });
    expect(actor?.permissions).toEqual(["leads_work", "units_hold"]);
    expect(actor && can(actor, "payments_record")).toBe(false);
    expect(actor && seesMoney(actor)).toBe(false);
  });

  it("a caretaker without a sales title, or on a non-developer team, is refused", async () => {
    mocks.userFindById.mockReturnValueOnce(
      buildQuery({ _id: STAFF, role: "caretaker", isActive: true, staffTitle: "agent" }),
    );
    expect(await resolveCrmActor(STAFF)).toBeNull();

    mocks.userFindById
      .mockReturnValueOnce(
        buildQuery({ _id: STAFF, role: "caretaker", isActive: true, staffTitle: "finance" }),
      )
      .mockReturnValueOnce(
        buildQuery({ _id: DEV, role: "admin", accountType: "owner", isActive: true }),
      );
    mocks.getTeamOwnerId.mockResolvedValue(DEV);
    expect(await resolveCrmActor(STAFF)).toBeNull();
  });

  it("a broker acts for a developer whose project they sell", async () => {
    mocks.userFindById.mockReturnValue(buildQuery({ _id: BROKER, role: "broker", isActive: true }));
    mocks.brokerFind.mockReturnValue(
      buildQuery([
        { developmentId: "p1", developerId: DEV },
        { developmentId: "p2", developerId: "other" },
      ]),
    );
    expect(await resolveCrmActor(BROKER)).toBeNull(); // two developers: must name one
    const actor = await resolveCrmActor(BROKER, DEV);
    expect(actor).toMatchObject({ kind: "broker", developerId: DEV, developmentIds: ["p1"] });
    expect(actor && can(actor, "units_hold")).toBe(true);
    expect(actor && can(actor, "leads_all")).toBe(false);
    expect(await resolveCrmActor(BROKER, "64b0000000000000000000ff")).toBeNull();
  });

  it("an inactive account is refused", async () => {
    mocks.userFindById.mockReturnValue(
      buildQuery({ _id: DEV, role: "admin", accountType: "developer", isActive: false }),
    );
    expect(await resolveCrmActor(DEV)).toBeNull();
  });
});
