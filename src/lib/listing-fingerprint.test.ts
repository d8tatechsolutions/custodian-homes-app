/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const chain = (value: unknown) => {
    const q = { select: () => q, limit: () => q, lean: () => Promise.resolve(value) };
    return q;
  };
  return {
    chain,
    known: [] as { url: string; hash: string; listingId: string }[],
    others: [] as { url: string; hash: string; listingId: string; propertyId: string }[],
    open: [] as { url: string }[],
    fpFind: vi.fn(),
    fpBulk: vi.fn(),
    flagBulk: vi.fn(),
    flagFind: vi.fn(),
  };
});

vi.mock("@/models/MediaFingerprint", () => ({
  MediaFingerprint: { find: m.fpFind, bulkWrite: m.fpBulk },
}));
vi.mock("@/models/ListingFlag", () => ({
  ListingFlag: { bulkWrite: m.flagBulk, find: m.flagFind },
}));
vi.mock("@/lib/broker-notify", () => ({ notifyListingFlagged: vi.fn() }));

import { fingerprintListingPhotos, flagDuplicatePhotos } from "./listing-fingerprint";

const A = "https://x.ufs.sh/f/a";
const B = "https://x.ufs.sh/f/b";
const target = { listingId: "sl:1", propertyId: "p1", urls: [A, B] };

beforeEach(() => {
  vi.clearAllMocks();
  m.known = [];
  m.others = [];
  m.open = [];
  m.fpFind.mockImplementation((filter: Record<string, unknown>) =>
    m.chain("url" in filter ? m.known : m.others),
  );
  m.fpBulk.mockResolvedValue({});
  m.flagBulk.mockResolvedValue({ upsertedCount: 1 });
  m.flagFind.mockImplementation(() => m.chain(m.open));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fingerprintListingPhotos", () => {
  it("reuses a photo's stored fingerprint instead of downloading it again", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    m.known = [
      { url: A, hash: "0000000000000000", listingId: "p:p1" },
      { url: B, hash: "ffffffffffffffff", listingId: "p:p1" },
    ];
    const result = await fingerprintListingPhotos(target);
    expect(fetch).not.toHaveBeenCalled();
    expect(result.hashes.size).toBe(2);
    expect(result.unreadable).toEqual([]);
    expect(result.repeated).toBe(0);
    // Stored under this listing too, so later checks find them.
    expect(m.fpBulk.mock.calls[0][0]).toHaveLength(2);
  });

  it("counts photos it cannot read, after one retry, and never fetches other hosts", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetch);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await fingerprintListingPhotos({
      ...target,
      urls: [A, "https://evil.example.com/x.jpg"],
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.unreadable.sort()).toEqual(["https://evil.example.com/x.jpg", A].sort());
    warn.mockRestore();
  });

  it("finds the same photo used twice in one listing", async () => {
    vi.stubGlobal("fetch", vi.fn());
    m.known = [
      { url: A, hash: "0000000000000000", listingId: "x" },
      { url: B, hash: "0000000000000001", listingId: "x" },
    ];
    expect((await fingerprintListingPhotos(target)).repeated).toBe(1);
    expect((await fingerprintListingPhotos({ ...target, urls: [A, A] })).repeated).toBe(1);
  });
});

describe("flagDuplicatePhotos", () => {
  it("flags near-identical photos on other properties and counts open flagged photos", async () => {
    m.others = [
      {
        url: "https://x.ufs.sh/f/other",
        hash: "0000000000000003",
        listingId: "bl:9",
        propertyId: "bl:9",
      },
      {
        url: "https://x.ufs.sh/f/far",
        hash: "00000000ffffffff",
        listingId: "bl:8",
        propertyId: "bl:8",
      },
    ];
    m.open = [{ url: A }, { url: A }];
    const result = await flagDuplicatePhotos(target, new Map([[A, "0000000000000000"]]));
    expect(m.flagBulk.mock.calls[0][0]).toHaveLength(1);
    expect(result).toEqual({ newFlags: 1, openFlags: 2, openPhotos: 1 });
    const filter = m.fpFind.mock.calls[0][0] as Record<string, unknown>;
    expect(filter).toEqual({ propertyId: { $ne: "p1" } });
  });
});
