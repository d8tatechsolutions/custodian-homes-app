/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  updateOne: vi.fn(),
  check: vi.fn(),
  settle: vi.fn(),
  audit: vi.fn(),
  notice: vi.fn(),
}));

vi.mock("@/models/Property", () => ({ Property: { updateOne: m.updateOne } }));
vi.mock("@/models/Unit", () => ({
  Unit: { find: () => ({ select: () => ({ lean: async () => [] }) }) },
}));
vi.mock("@/lib/listing-check", () => ({
  AUTO_REVIEWER: "auto-check",
  runListingCheck: m.check,
  settlePhotoFlags: m.settle,
}));
vi.mock("@/lib/listing-fingerprint", () => ({ fingerprintListingPhotos: vi.fn() }));
vi.mock("@/lib/audit-records", () => ({ recordAudit: m.audit }));
vi.mock("@/lib/broker-notify", () => ({
  sendMarketplaceNotice: m.notice,
  systemAdminIds: async () => ["sys-1"],
}));

import {
  checkAndPublish,
  checkedFieldsChanged,
  decideListing,
  listingCheckView,
  publishStep,
} from "./property-publish";

const base = {
  _id: "p1",
  ownerId: "o1",
  title: "Palm Court",
  location: "Nyali, Mombasa",
  description: "Sea view",
  images: ["https://x.ufs.sh/f/1"],
};

beforeEach(() => {
  vi.clearAllMocks();
  m.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("publishStep", () => {
  const step = (
    before: Record<string, unknown>,
    wantsPublished: boolean | undefined,
    fieldsChanged = false,
    systemAdmin = false,
  ) => publishStep({ systemAdmin, before: { ...base, ...before }, wantsPublished, fieldsChanged });

  it("checks when an owner turns Published on", () => {
    expect(step({ published: false }, true)).toBe("check");
    expect(step({ published: false, listingCheck: { status: "rejected" } }, true)).toBe("check");
  });

  it("checks a live or waiting property again only when checked fields change", () => {
    expect(step({ published: true }, true, false)).toBe("none");
    expect(step({ published: true }, true, true)).toBe("check");
    expect(step({ published: true }, undefined, true)).toBe("check");
    expect(step({ published: false, listingCheck: { status: "under_review" } }, true, false)).toBe(
      "none",
    );
    expect(step({ published: false, listingCheck: { status: "under_review" } }, true, true)).toBe(
      "check",
    );
  });

  it("withdraws when the owner turns it off", () => {
    expect(step({ published: true }, false)).toBe("withdraw");
    expect(step({ published: false, listingCheck: { status: "under_review" } }, false)).toBe(
      "withdraw",
    );
    expect(step({ published: false }, false)).toBe("none");
  });

  it("lets the system admin publish or unpublish directly", () => {
    expect(step({ published: false }, true, false, true)).toBe("admin");
    expect(step({ published: true }, false, false, true)).toBe("admin");
    expect(step({ published: true }, true, true, true)).toBe("none");
  });
});

describe("checkedFieldsChanged", () => {
  it("looks only at name, location, description and photos", () => {
    expect(checkedFieldsChanged(base, { price: 10 })).toBe(false);
    expect(checkedFieldsChanged(base, { title: " Palm Court " })).toBe(false);
    expect(checkedFieldsChanged(base, { title: "Palm Court II" })).toBe(true);
    expect(checkedFieldsChanged(base, { images: ["https://x.ufs.sh/f/1"] })).toBe(false);
    expect(checkedFieldsChanged(base, { images: ["https://x.ufs.sh/f/2"] })).toBe(true);
    expect(checkedFieldsChanged(base, { description: "Sea view, pool" })).toBe(true);
  });
});

describe("checkAndPublish", () => {
  it("publishes when the check passes", async () => {
    m.check.mockResolvedValue({ passed: true, reasons: [], matches: [] });
    expect(await checkAndPublish(base, { userId: "o1", role: "admin" })).toEqual({ passed: true });
    const set = m.updateOne.mock.calls[0][1].$set;
    expect(set.published).toBe(true);
    expect(set["listingCheck.status"]).toBe("passed");
    expect(m.notice).not.toHaveBeenCalled();
  });

  it("keeps it off Find a Home, stores only what the owner may see, and tells the admins", async () => {
    m.check.mockResolvedValue({
      passed: false,
      reasons: [{ code: "contact_link", field: "description" }, { code: "same_home" }],
      matches: [],
    });
    expect(await checkAndPublish(base, { userId: "o1", role: "admin" })).toEqual({
      passed: false,
    });
    const set = m.updateOne.mock.calls[0][1].$set;
    expect(set.published).toBe(false);
    expect(set["listingCheck.status"]).toBe("under_review");
    expect(set["listingCheck.reasons"].map((r: { code: string }) => r.code)).toEqual([
      "contact_link",
    ]);
    expect(m.notice).toHaveBeenCalledWith(
      "sys-1",
      expect.objectContaining({ type: "listing:flagged" }),
    );
  });
});

describe("decideListing", () => {
  it("approves only a property waiting for a person and settles its photo flags", async () => {
    expect(await decideListing("p1", "approve", "", "sys-1")).toBe(true);
    const [filter, update] = m.updateOne.mock.calls[0];
    expect(filter).toMatchObject({ _id: "p1", "listingCheck.status": "under_review" });
    expect(update.$set).toMatchObject({ published: true, "listingCheck.hold": false });
    expect(m.settle).toHaveBeenCalledWith("p:p1", "sys-1");
  });

  it("a take-down needs a published property and sets a hold", async () => {
    expect(await decideListing("p1", "take_down", "Wrong photos", "sys-1")).toBe(true);
    const [filter, update] = m.updateOne.mock.calls[0];
    expect(filter).toMatchObject({ _id: "p1", published: true });
    expect(update.$set).toMatchObject({
      published: false,
      "listingCheck.status": "rejected",
      "listingCheck.hold": true,
      "listingCheck.note": "Wrong photos",
    });
  });

  it("reports when nothing matched", async () => {
    m.updateOne.mockResolvedValue({ modifiedCount: 0 });
    expect(await decideListing("p1", "reject", "x", "sys-1")).toBe(false);
  });
});

describe("listingCheckView", () => {
  it("shows the owner only fixable findings", () => {
    expect(
      listingCheckView({
        ...base,
        listingCheck: {
          status: "under_review",
          reasons: [
            { code: "name_caps", field: "name" },
            { code: "duplicate_photo", count: 1 },
          ],
        },
      }),
    ).toEqual({
      status: "under_review",
      note: "",
      reasons: [{ code: "name_caps", field: "name", count: undefined }],
      personCheck: true,
    });
  });
});
