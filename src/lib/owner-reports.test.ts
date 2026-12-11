/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const notify = vi.hoisted(() => ({ notifyUser: vi.fn() }));
const statements = vi.hoisted(() => ({ ownerStatement: vi.fn() }));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => notify);
vi.mock("@/lib/owner-statements", async (original) => ({
  ...(await original<typeof import("@/lib/owner-statements")>()),
  ...statements,
}));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));
vi.mock("@/models/Notification", () => ({ Notification: getModelStubs().notification }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { lastMonth, managerStatements, runOwnerReports } from "@/lib/owner-reports";

const { managerAppointment, notification, property, user } = getModelStubs();
const appointment = (id: string, propertyId: string, ownerId: string) => ({
  _id: id,
  propertyId,
  ownerId,
  managerUserId: "m1",
  status: "active",
  feePercent: 10,
  rentTo: "manager",
});

beforeEach(() => {
  resetModelStubs();
  notify.notifyUser.mockReset().mockResolvedValue(true);
  statements.ownerStatement.mockReset().mockResolvedValue({
    currency: "KES",
    rentTo: "manager",
    billed: 100_000,
    collected: 80_000,
    fee: 8_000,
    repairs: 2_000,
    dueToOwner: 70_000,
    feeDueToManager: 0,
  });
  managerAppointment.find.mockReturnValue(
    buildQuery([
      appointment("a1", "p1", "o2"),
      appointment("a2", "p2", "o1"),
      appointment("a3", "p3", "o1"),
    ]),
  );
  property.find.mockReturnValue(
    buildQuery([
      { _id: "p1", title: "TEST - One" },
      { _id: "p2", title: "TEST - Two" },
      { _id: "p3", title: "TEST - Three" },
    ]),
  );
  user.find.mockReturnValue(
    buildQuery([
      { _id: "o1", name: "Amina" },
      { _id: "o2", name: "Baraka" },
    ]),
  );
  user.findById.mockReturnValue(buildQuery({ settings: { language: "en" } }));
  notification.find.mockReturnValue(buildQuery([]));
});

describe("a manager's statement for every owner", () => {
  it("lists only this manager's properties, owner by owner", async () => {
    const rows = await managerStatements("m1", "2026-11");
    expect(managerAppointment.find.mock.calls[0][0]).toMatchObject({ managerUserId: "m1" });
    expect(rows.map((r) => [r.ownerName, r.propertyTitle])).toEqual([
      ["Amina", "TEST - Three"],
      ["Amina", "TEST - Two"],
      ["Baraka", "TEST - One"],
    ]);
  });
});

describe("the owner's monthly report", () => {
  it("is last month's, East Africa Time", () => {
    expect(lastMonth(new Date("2027-01-03T06:00:00Z"))).toBe("2026-12");
    // Already February in Nairobi.
    expect(lastMonth(new Date("2027-01-31T22:00:00Z"))).toBe("2027-01");
  });

  it("sends one report per owner, in the first week only", async () => {
    expect(await runOwnerReports(new Date("2026-12-11T03:00:00Z"))).toHaveProperty("skipped");
    expect(await runOwnerReports(new Date("2026-12-02T03:00:00Z"))).toEqual({ sent: 2, left: 0 });
    const toAmina = notify.notifyUser.mock.calls.find(([id]) => id === "o1")?.[1];
    expect(toAmina).toMatchObject({
      type: "manager:statement",
      title: "Your report for November 2026",
      data: { eventId: "o1:2026-11" },
    });
    expect(toAmina.body.split("\n")).toHaveLength(2);
    expect(toAmina.body).toContain("TEST - Two");
    expect(toAmina.body).not.toContain("TEST - One");
  });

  it("is not sent twice", async () => {
    notification.find.mockReturnValue(buildQuery([{ recipientUserId: "o1" }]));
    expect(await runOwnerReports(new Date("2026-12-03T03:00:00Z"))).toEqual({ sent: 1, left: 0 });
  });
});
