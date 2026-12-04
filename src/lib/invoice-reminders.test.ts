/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const notify = vi.hoisted(() => ({ notifyUser: vi.fn() }));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => notify);
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));

import { reminderFor, runInvoiceReminders } from "@/lib/invoice-reminders";

const { invoice, tenant, managerAppointment } = getModelStubs();
const NOW = new Date("2027-01-10T03:00:00.000Z");
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

beforeEach(() => {
  resetModelStubs();
  notify.notifyUser.mockReset().mockResolvedValue(true);
  tenant.findById.mockReturnValue(buildQuery({ userId: "tu1" }));
  invoice.updateOne.mockResolvedValue({ modifiedCount: 1 });
  invoice.aggregate.mockResolvedValue([]);
  managerAppointment.find.mockReturnValue(buildQuery([]));
});

describe("which reminder (INV-5)", () => {
  it("3 days before, on the day, then each week unpaid, at most 4", () => {
    expect(reminderFor(day("2027-01-13"), NOW)).toBe("before");
    expect(reminderFor(day("2027-01-12"), NOW)).toBeNull();
    expect(reminderFor(day("2027-01-10"), NOW)).toBe("due");
    expect(reminderFor(day("2027-01-05"), NOW)).toBeNull();
    expect(reminderFor(day("2027-01-03"), NOW)).toBe("overdue-1");
    expect(reminderFor(day("2026-12-27"), NOW)).toBe("overdue-2");
    expect(reminderFor(day("2026-11-01"), NOW)).toBe("overdue-4");
  });

  it("never the same one twice; a missed week catches up once", () => {
    expect(reminderFor(day("2027-01-10"), NOW, ["due"])).toBeNull();
    // 9 days late, the day-7 run was missed: week 1 is sent now.
    expect(reminderFor(day("2027-01-01"), NOW, ["due"])).toBe("overdue-1");
    expect(reminderFor(day("2027-01-01"), NOW, ["due", "overdue-1"])).toBeNull();
  });
});

describe("sending them (INV-5)", () => {
  it("claims each reminder on the invoice before telling the tenant", async () => {
    invoice.find.mockReturnValue(
      buildQuery([
        {
          _id: "i1",
          tenantId: "t1",
          propertyId: "p1",
          ownerId: "o1",
          invoiceNumber: "INV-1",
          amountDue: 20_000,
          amountPaid: 5_000,
          dueDate: day("2027-01-13"),
        },
        // Paid in full: nothing to remind.
        {
          _id: "i2",
          tenantId: "t1",
          propertyId: "p1",
          ownerId: "o1",
          amountDue: 20_000,
          amountPaid: 20_000,
          dueDate: day("2027-01-10"),
        },
      ]),
    );
    const result = await runInvoiceReminders(NOW);
    expect(result).toEqual({ tenants: 1, summaries: 0 });
    expect(invoice.updateOne).toHaveBeenCalledWith(
      { _id: "i1", remindersSent: { $ne: "before" } },
      { $addToSet: { remindersSent: "before" } },
    );
    expect(notify.notifyUser).toHaveBeenCalledWith(
      "tu1",
      expect.objectContaining({
        type: "invoice:reminder",
        body: "Invoice INV-1 for KES 15,000 is due on 2027-01-13.",
      }),
    );
  });

  it("a reminder another run claimed is not sent", async () => {
    invoice.find.mockReturnValue(
      buildQuery([
        {
          _id: "i1",
          tenantId: "t1",
          propertyId: "p1",
          ownerId: "o1",
          amountDue: 20_000,
          amountPaid: 0,
          dueDate: day("2027-01-10"),
        },
      ]),
    );
    invoice.updateOne.mockResolvedValue({ modifiedCount: 0 });
    expect(await runInvoiceReminders(NOW)).toEqual({ tenants: 0, summaries: 0 });
    expect(notify.notifyUser).not.toHaveBeenCalled();
  });

  it("one daily summary each for the owner and the manager, across properties", async () => {
    invoice.find.mockReturnValue(buildQuery([]));
    invoice.aggregate.mockResolvedValue([
      { _id: { ownerId: "o1", propertyId: "p1" }, count: 2, due: 40_000, paid: 10_000 },
      { _id: { ownerId: "o1", propertyId: "p2" }, count: 1, due: 15_000, paid: 0 },
    ]);
    managerAppointment.find.mockReturnValue(
      buildQuery([{ propertyId: "p2", managerUserId: "m1" }]),
    );
    const result = await runInvoiceReminders(NOW);
    expect(result.summaries).toBe(2);
    const bodies = Object.fromEntries(
      notify.notifyUser.mock.calls.map(([userId, n]) => [userId, n.body]),
    );
    expect(bodies).toEqual({
      o1: "Overdue invoices: 3, KES 45,000 unpaid in all.",
      m1: "Overdue invoices: 1, KES 15,000 unpaid in all.",
    });
    expect(notify.notifyUser.mock.calls[0][1].data.eventId).toBe("o1:overdue-summary:2027-01-10");
  });
});
