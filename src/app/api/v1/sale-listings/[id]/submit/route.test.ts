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
    actor: { userId: "owner-1", role: "admin" } as { userId: string; role: string },
    listing: { findById: vi.fn(), updateOne: vi.fn() },
    property: { findById: vi.fn() },
    check: vi.fn(),
    reviewed: vi.fn(),
    submitted: vi.fn(),
    audit: vi.fn(),
  };
});

const verify = vi.hoisted(() => ({ ownerCanPublish: vi.fn() }));
vi.mock("@/lib/verification-server", () => verify);
vi.mock("@/lib/broker-listing-access", () => ({
  listingActor: async () => m.actor,
  guardWrite: async () => null,
  requireVerifiedBroker: async () => null,
}));
vi.mock("@/models/SaleListing", () => ({
  SaleListing: m.listing,
  MIN_SALE_LISTING_PHOTOS: 3,
  SALE_LISTING_LIFETIME_DAYS: 60,
}));
vi.mock("@/models/Property", () => ({ Property: m.property }));
vi.mock("@/models/Unit", () => ({ Unit: {} }));
vi.mock("@/lib/listing-check", () => ({ AUTO_REVIEWER: "auto-check", runListingCheck: m.check }));
vi.mock("@/lib/sale-notify", () => ({
  notifySaleReviewed: m.reviewed,
  notifySaleSubmitted: m.submitted,
}));
vi.mock("@/lib/audit-records", () => ({ recordAudit: m.audit }));

import { POST } from "@/app/api/v1/sale-listings/[id]/submit/route";

const ID = "64b000000000000000000001";
const photos = [1, 2, 3].map((n) => ({ url: `https://x.ufs.sh/f/${n}`, key: `${n}` }));
const listing = (over: Record<string, unknown> = {}) => ({
  _id: ID,
  ownerId: "owner-1",
  propertyId: "p1",
  unitId: "",
  title: "House in Karen",
  description: "",
  county: "Nairobi",
  area: "Karen",
  price: 20_000_000,
  photos,
  status: "draft",
  ...over,
});
const call = () =>
  POST(buildRequest(`/api/v1/sale-listings/${ID}/submit`, { method: "POST" }), {
    params: Promise.resolve({ id: ID }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  verify.ownerCanPublish.mockResolvedValue(true);
  m.actor = { userId: "owner-1", role: "admin" };
  m.listing.findById.mockImplementation(() => m.chain(listing()));
  m.listing.updateOne.mockResolvedValue({ modifiedCount: 1 });
  m.property.findById.mockImplementation(() =>
    m.chain({ title: "Karen House", location: "Karen" }),
  );
});

describe("POST /api/v1/sale-listings/[id]/submit", () => {
  it("puts the listing live at once when the automatic check finds nothing", async () => {
    m.check.mockResolvedValue({ passed: true, reasons: [], matches: [] });
    const res = await call();
    expect(res.status).toBe(200);
    const set = m.listing.updateOne.mock.calls[1][1].$set;
    expect(set.status).toBe("approved");
    expect(set.reviewedByUserId).toBe("auto-check");
    expect(set.expiresAt.getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000);
    expect(m.reviewed).toHaveBeenCalled();
    expect(m.submitted).not.toHaveBeenCalled();
    const body = (await res.json()) as { check: { passed: boolean } };
    expect(body.check.passed).toBe(true);
  });

  it("waits for a person when the check finds something, and tells the owner only what they can fix", async () => {
    m.check.mockResolvedValue({
      passed: false,
      reasons: [
        { code: "contact_phone", field: "description" },
        { code: "duplicate_photo", count: 2 },
      ],
      matches: [],
    });
    const res = await call();
    expect(res.status).toBe(200);
    const set = m.listing.updateOne.mock.calls[1][1].$set;
    expect(set.status).toBeUndefined(); // stays "submitted" from the claim
    expect(set.duplicateFlags).toBe(2);
    expect(set.approvedAt).toBeUndefined();
    expect(m.submitted).toHaveBeenCalled();
    expect(m.reviewed).not.toHaveBeenCalled();
    const body = (await res.json()) as {
      check: { passed: boolean; reasons: { code: string }[]; personCheck: boolean };
    };
    expect(body.check.passed).toBe(false);
    expect(body.check.reasons.map((r) => r.code)).toEqual(["contact_phone"]);
    expect(body.check.personCheck).toBe(true);
  });

  it("claims the listing before checking, so a same-home submission at the same moment sees it", async () => {
    let statusDuringCheck = "";
    m.check.mockImplementation(async () => {
      statusDuringCheck = m.listing.updateOne.mock.calls[0][1].$set.status;
      return { passed: true, reasons: [], matches: [] };
    });
    await call();
    const [claimFilter, claim] = m.listing.updateOne.mock.calls[0];
    expect(claimFilter).toEqual({ _id: ID, status: { $in: ["draft", "rejected"] } });
    expect(statusDuringCheck).toBe("submitted");
    // Until the check finishes, it would read as "could not finish" (a person looks).
    expect(claim.$set.checkReasons).toEqual([{ code: "check_failed" }]);
    const [finalFilter] = m.listing.updateOne.mock.calls[1];
    expect(finalFilter).toEqual({
      _id: ID,
      status: "submitted",
      submittedAt: claim.$set.submittedAt,
    });
  });

  it("a second click while it is being checked gets 409 and runs no second check", async () => {
    m.listing.updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
    const res = await call();
    expect(res.status).toBe(409);
    expect(m.check).not.toHaveBeenCalled();
  });

  it("does not publish a listing the owner edited while it was being checked", async () => {
    m.check.mockResolvedValue({ passed: true, reasons: [], matches: [] });
    m.listing.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockResolvedValueOnce({ modifiedCount: 0 });
    const res = await call();
    expect(res.status).toBe(409);
    expect(m.reviewed).not.toHaveBeenCalled();
  });

  it("refuses a listing that is not a draft", async () => {
    m.listing.findById.mockImplementation(() => m.chain(listing({ status: "approved" })));
    const res = await call();
    expect(res.status).toBe(409);
    expect(m.check).not.toHaveBeenCalled();
  });

  it("an owner who is not verified yet can't put a home on the Marketplace (decision 2026-12-03)", async () => {
    verify.ownerCanPublish.mockResolvedValue(false);
    const res = await call();
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code?: string }).code).toBe("verification_required");
    expect(m.check).not.toHaveBeenCalled();
  });

  it("does not run the check while photos are missing", async () => {
    m.listing.findById.mockImplementation(() => m.chain(listing({ photos: [] })));
    const res = await call();
    expect(res.status).toBe(400);
    expect(m.check).not.toHaveBeenCalled();
  });
});
