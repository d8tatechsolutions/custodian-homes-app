/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest } from "@/test/utils/api-request";

const m = vi.hoisted(() => {
  const chain = (value: unknown) => {
    const q = { select: () => q, lean: () => Promise.resolve(value) };
    return q;
  };
  return {
    chain,
    listing: { findById: vi.fn(), updateOne: vi.fn() },
    settle: vi.fn(),
    reviewed: vi.fn(),
    audit: vi.fn(),
  };
});

vi.mock("@/lib/feature-flags", () => ({ isBrokerBidsEnabled: () => true }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => null, checkSameOrigin: () => null }));
vi.mock("@/lib/system-admin-guard", () => ({
  requireSystemAdmin: async () => ({ userId: "sys-1" }),
}));
vi.mock("@/models/SaleListing", () => ({
  SaleListing: m.listing,
  MIN_SALE_LISTING_PHOTOS: 3,
  SALE_LISTING_LIFETIME_DAYS: 60,
}));
vi.mock("@/lib/listing-check", () => ({ settlePhotoFlags: m.settle }));
vi.mock("@/lib/sale-notify", () => ({ notifySaleReviewed: m.reviewed }));
vi.mock("@/lib/audit-records", () => ({ recordAudit: m.audit }));

import { POST } from "@/app/api/v1/sale-listings/[id]/review/route";

const ID = "64b000000000000000000001";
const call = (body: unknown) =>
  POST(buildRequest(`/api/v1/sale-listings/${ID}/review`, { method: "POST", body }), {
    params: Promise.resolve({ id: ID }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.listing.updateOne.mockResolvedValue({ modifiedCount: 1 });
  m.listing.findById.mockImplementation(() =>
    m.chain({
      _id: ID,
      ownerId: "o1",
      propertyId: "p1",
      unitId: "",
      title: "Home",
      status: "approved",
    }),
  );
});

describe("POST /api/v1/sale-listings/[id]/review", () => {
  it("approves a listing waiting for a person, clears the hold and settles its photo flags", async () => {
    const res = await call({ decision: "approve" });
    expect(res.status).toBe(200);
    const [filter, update] = m.listing.updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: ID, status: "submitted" });
    expect(update.$set).toMatchObject({ status: "approved", reviewHold: false, checkReasons: [] });
    expect(m.settle).toHaveBeenCalledWith(`sl:${ID}`, "sys-1");
  });

  it("rejecting puts a hold on, so the next submission comes back to a person", async () => {
    const res = await call({ decision: "reject", note: "Photos are not of this home" });
    expect(res.status).toBe(200);
    expect(m.listing.updateOne.mock.calls[0][1].$set).toMatchObject({
      status: "rejected",
      reviewHold: true,
    });
    expect(m.settle).not.toHaveBeenCalled();
  });

  it("takes a live listing down with a reason and tells the owner", async () => {
    const res = await call({ decision: "take_down", note: "Mandate expired" });
    expect(res.status).toBe(200);
    const [filter, update] = m.listing.updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: ID, status: "approved" });
    expect(update.$set).toMatchObject({ status: "rejected", reviewHold: true, expiresAt: null });
    expect(m.reviewed).toHaveBeenCalledWith(expect.anything(), { takenDown: true });
    expect(m.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "sale_listing.taken_down" }),
    );
  });

  it("needs a reason to reject or take down", async () => {
    expect((await call({ decision: "take_down" })).status).toBe(400);
    expect((await call({ decision: "reject", note: "  " })).status).toBe(400);
    expect(m.listing.updateOne).not.toHaveBeenCalled();
  });

  it("409 when a take-down finds nothing live", async () => {
    m.listing.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const res = await call({ decision: "take_down", note: "x" });
    expect(res.status).toBe(409);
  });
});
