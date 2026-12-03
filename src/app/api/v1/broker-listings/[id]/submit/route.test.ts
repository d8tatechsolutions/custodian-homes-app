/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest } from "@/test/utils/api-request";

const m = vi.hoisted(() => ({
  doc: null as Record<string, unknown> | null,
  listing: { findById: vi.fn(), updateOne: vi.fn() },
  check: vi.fn(),
  reviewed: vi.fn(),
  submitted: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/broker-listing-access", () => ({
  listingActor: async () => ({ userId: "broker-1", role: "broker" }),
  guardWrite: async () => null,
  requireVerifiedBroker: async () => null,
  loadOwnListing: async () => m.doc,
}));
vi.mock("@/models/BrokerListing", () => ({
  BrokerListing: m.listing,
  BROKER_LISTING_LIFETIME_DAYS: 60,
  MIN_BROKER_LISTING_PHOTOS: 3,
}));
vi.mock("@/lib/listing-check", () => ({ AUTO_REVIEWER: "auto-check", runListingCheck: m.check }));
vi.mock("@/lib/broker-notify", () => ({
  notifyBrokerListingReviewed: m.reviewed,
  notifyBrokerListingSubmitted: m.submitted,
}));
vi.mock("@/lib/audit", () => ({ writeAuditEvent: m.audit }));

import { POST } from "@/app/api/v1/broker-listings/[id]/submit/route";

const ID = "64b000000000000000000002";
const ready = () => ({
  _id: ID,
  brokerUserId: "broker-1",
  purpose: "rent",
  title: "Garden Villa",
  description: "",
  county: "Nairobi",
  area: "Karen",
  price: 150_000,
  photos: [1, 2, 3].map((n) => ({ url: `https://x.ufs.sh/f/${n}` })),
  mandateDocument: { url: "https://x.ufs.sh/f/mandate" },
  ownerContact: { name: "Owner", phone: "+254712345678" },
  exactLocation: { address: "Plot 12, Karen Road" },
  status: "draft",
});
const call = () =>
  POST(buildRequest(`/api/v1/broker-listings/${ID}/submit`, { method: "POST" }), {
    params: Promise.resolve({ id: ID }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.doc = ready();
  m.listing.updateOne.mockResolvedValue({ modifiedCount: 1 });
  m.listing.findById.mockImplementation(() => ({
    lean: async () => ({ ...ready(), status: "approved" }),
  }));
});

describe("POST /api/v1/broker-listings/[id]/submit", () => {
  it("goes live at once when the automatic check finds nothing", async () => {
    m.check.mockResolvedValue({ passed: true, reasons: [], matches: [] });
    const res = await call();
    expect(res.status).toBe(200);
    const set = m.listing.updateOne.mock.calls[1][1].$set;
    expect(set).toMatchObject({ status: "approved", reviewedByUserId: "auto-check" });
    expect(m.reviewed).toHaveBeenCalled();
    expect(m.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "broker_listing.auto_approved" }),
    );
  });

  it("waits for a person when the check finds something", async () => {
    m.check.mockResolvedValue({ passed: false, reasons: [{ code: "same_home" }], matches: [] });
    const res = await call();
    expect(res.status).toBe(200);
    expect(m.listing.updateOne.mock.calls[0][1].$set.status).toBe("submitted");
    expect(m.listing.updateOne.mock.calls[1][1].$set).toMatchObject({
      checkReasons: [{ code: "same_home" }],
    });
    expect(m.submitted).toHaveBeenCalled();
    expect(m.reviewed).not.toHaveBeenCalled();
  });

  it("checks the required evidence first", async () => {
    m.doc = { ...ready(), mandateDocument: { url: "" } };
    const res = await call();
    expect(res.status).toBe(400);
    expect(m.check).not.toHaveBeenCalled();
  });
});
