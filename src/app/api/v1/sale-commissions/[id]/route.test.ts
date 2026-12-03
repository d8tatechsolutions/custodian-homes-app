/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest } from "@/test/utils/api-request";

const m = vi.hoisted(() => ({
  actor: { userId: "owner-1", role: "admin" } as { userId: string; role: string },
  doc: {} as Record<string, unknown>,
  commission: { findById: vi.fn(), updateOne: vi.fn() },
  notify: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/broker-listing-access", () => ({
  listingActor: async () => m.actor,
  guardWrite: async () => null,
  requireVerifiedBroker: async () => null,
}));
vi.mock("@/models/SaleCommission", () => ({ SaleCommission: m.commission }));
vi.mock("@/models/SaleListing", () => ({ SaleListing: {} }));
vi.mock("@/models/Property", () => ({ Property: {} }));
vi.mock("@/models/Unit", () => ({ Unit: {} }));
vi.mock("@/lib/sale-notify", () => ({ notifySaleCommission: m.notify }));
vi.mock("@/lib/audit-records", () => ({ recordAudit: m.audit }));

import { POST } from "@/app/api/v1/sale-commissions/[id]/route";

const ID = "64b000000000000000000009";
const call = (body: unknown) =>
  POST(buildRequest(`/api/v1/sale-commissions/${ID}`, { method: "POST", body }), {
    params: Promise.resolve({ id: ID }),
  });
const as = (userId: string, role: string) => {
  m.actor = { userId, role };
};

beforeEach(() => {
  vi.clearAllMocks();
  m.doc = {
    _id: ID,
    ownerId: "owner-1",
    brokerUserId: "broker-1",
    propertyId: "p1",
    title: "House",
    amount: 540_000,
    status: "owed",
  };
  m.commission.findById.mockImplementation(() => ({ lean: () => Promise.resolve(m.doc) }));
  m.commission.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("POST /api/v1/sale-commissions/[id]", () => {
  it("the owner marks it paid; the broker is told", async () => {
    as("owner-1", "admin");
    const res = await call({ action: "mark_paid", note: "M-Pesa" });
    expect(res.status).toBe(200);
    expect(m.commission.updateOne.mock.calls[0]).toEqual([
      { _id: ID, status: "owed" },
      { $set: expect.objectContaining({ status: "paid", paidNote: "M-Pesa" }) },
    ]);
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ event: "paid" }));
  });

  it("the broker can't mark it paid, and the owner can't confirm it", async () => {
    as("broker-1", "broker");
    expect((await call({ action: "mark_paid" })).status).toBe(409);
    m.doc.status = "paid";
    as("owner-1", "admin");
    expect((await call({ action: "confirm" })).status).toBe(409);
  });

  it("the broker confirms a paid commission or disputes it with a reason", async () => {
    m.doc.status = "paid";
    as("broker-1", "broker");
    expect((await call({ action: "confirm" })).status).toBe(200);
    expect((await call({ action: "dispute" })).status).toBe(400);
    expect((await call({ action: "dispute", reason: "Never received" })).status).toBe(200);
  });

  it("only the system admin settles a dispute, with a decision and the amount owed", async () => {
    m.doc.status = "disputed";
    as("owner-1", "admin");
    expect((await call({ action: "resolve", outcome: "cancelled", note: "No sale" })).status).toBe(
      409,
    );
    as("admin-9", "system-admin");
    expect((await call({ action: "resolve", outcome: "owed", note: "Checked" })).status).toBe(400);
    const res = await call({
      action: "resolve",
      outcome: "owed",
      amount: 500_000,
      note: "Checked",
    });
    expect(res.status).toBe(200);
    expect(m.commission.updateOne.mock.calls.at(-1)?.[1].$set).toMatchObject({
      status: "owed",
      amount: 500_000,
    });
  });

  it("someone else's commission is not found", async () => {
    as("broker-2", "broker");
    expect((await call({ action: "confirm" })).status).toBe(404);
    as("owner-2", "admin");
    expect((await call({ action: "mark_paid" })).status).toBe(404);
  });
});
