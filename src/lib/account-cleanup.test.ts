/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const h = vi.hoisted(() => ({ notifyUser: vi.fn(), recordAudit: vi.fn(), exists: vi.fn() }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: h.notifyUser }));
vi.mock("@/lib/audit-records", () => ({ recordAudit: h.recordAudit }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Notification", () => ({
  Notification: { deleteMany: vi.fn().mockResolvedValue({}) },
}));
for (const name of [
  "Application",
  "BrokerProfile",
  "Development",
  "ManagementAssignment",
  "ManagerAppointment",
  "Property",
  "PropertyFavorite",
  "SaleListing",
  "TeamMembership",
  "Tenant",
  "UnitFavorite",
  "Visit",
]) {
  vi.doMock(`@/models/${name}`, () => ({ [name]: { exists: h.exists } }));
}

const { user } = getModelStubs();
const NOW = new Date("2027-02-01T03:00:00.000Z");

beforeEach(() => {
  resetModelStubs();
  h.notifyUser.mockReset().mockResolvedValue(true);
  h.exists.mockReset().mockResolvedValue(null);
  user.updateOne.mockResolvedValue({ modifiedCount: 1 });
  user.deleteOne = vi.fn().mockResolvedValue({ deletedCount: 1 });
});

describe("unconfirmed, empty accounts (ACC-4)", () => {
  it("only self-made accounts, reminded first, removed after the notice", async () => {
    const { runAccountCleanup } = await import("@/lib/account-cleanup");
    user.find
      .mockReturnValueOnce(buildQuery([{ _id: "u1" }]))
      .mockReturnValueOnce(buildQuery([{ _id: "u2", role: "member" }]));
    const result = await runAccountCleanup(NOW);
    expect(result).toEqual({ reminded: 1, removed: 1 });
    const [remindFilter] = user.find.mock.calls[0];
    expect(remindFilter).toMatchObject({
      isVerified: false,
      role: { $in: ["member", "admin", "broker"] },
      cleanupReminderAt: null,
    });
    const [removeFilter] = user.find.mock.calls[1];
    // Removed only 23 days or more after the reminder.
    expect(removeFilter.cleanupReminderAt).toEqual({
      $ne: null,
      $lte: new Date(NOW.getTime() - 23 * 86_400_000),
    });
    expect(h.notifyUser).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ type: "account:cleanup" }),
    );
    expect(user.deleteOne).toHaveBeenCalledWith({ _id: "u2", isVerified: false });
  });

  it("any data keeps the account", async () => {
    const { runAccountCleanup } = await import("@/lib/account-cleanup");
    h.exists.mockResolvedValue({ _id: "x" });
    user.find
      .mockReturnValueOnce(buildQuery([{ _id: "u1" }]))
      .mockReturnValueOnce(buildQuery([{ _id: "u2", role: "member" }]));
    expect(await runAccountCleanup(NOW)).toEqual({ reminded: 0, removed: 0 });
    expect(user.deleteOne).not.toHaveBeenCalled();
  });
});
