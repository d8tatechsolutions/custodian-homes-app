/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  findOne: vi.fn(),
  create: vi.fn(),
  rateUpsert: vi.fn(),
  lock: vi.fn(),
}));

function query(value: unknown) {
  const q = { sort: () => q, lean: async () => value };
  return q;
}

vi.mock("@/lib/memory-cache", () => ({
  cached: async (_k: string, _ms: number, fn: () => unknown) => fn(),
  invalidateCached: vi.fn(),
}));
vi.mock("@/models/FxSnapshot", () => ({
  FxSnapshot: { findOne: db.findOne, create: db.create },
}));
vi.mock("@/models/FxRate", () => ({ FxRate: { updateOne: db.rateUpsert } }));
vi.mock("mongoose", () => ({
  default: { connection: { collection: () => ({ updateOne: db.lock }) } },
}));

import { deviations, getRates, guardJumps, refreshRates } from "@/lib/fx-rates";

const NOW = new Date("2026-12-11T10:00:00Z");

function stubFeeds(feeds: {
  paid?: Record<string, number> | null;
  free?: Record<string, number> | null;
}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.startsWith("https://openexchangerates.org")) {
        if (!feeds.paid) return { ok: false, status: 500, json: async () => ({}) };
        return {
          ok: true,
          json: async () => ({ base: "USD", timestamp: NOW.getTime() / 1000, rates: feeds.paid }),
        };
      }
      if (!feeds.free) return { ok: false, status: 500, json: async () => ({}) };
      return {
        ok: true,
        json: async () => ({
          result: "success",
          base_code: "USD",
          time_last_update_unix: NOW.getTime() / 1000,
          rates: feeds.free,
        }),
      };
    }),
  );
}

beforeEach(() => {
  db.findOne.mockReset().mockReturnValue(query(null));
  db.create
    .mockReset()
    .mockImplementation(async (doc: Record<string, unknown>) => ({ toObject: () => doc }));
  db.rateUpsert.mockReset().mockResolvedValue({});
  db.lock.mockReset().mockResolvedValue({});
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  delete process.env.OPENEXCHANGERATES_APP_ID;
});
afterEach(() => vi.unstubAllGlobals());

describe("rate guards", () => {
  it("measures the difference between two sources", () => {
    expect(deviations({ KES: 130 }, { KES: 129 }).KES).toBeCloseTo(0.775, 2);
  });

  it("refuses a jump over 15% and keeps missing currencies", () => {
    const { rates, refused } = guardJumps({ USD: 1, KES: 200 }, { USD: 1, KES: 129, UGX: 3700 });
    expect(rates.KES).toBe(129);
    expect(rates.UGX).toBe(3700);
    expect(refused).toEqual(["KES"]);
  });
});

describe("refreshRates", () => {
  it("uses the free daily feed without a key", async () => {
    stubFeeds({ free: { KES: 129.1, UGX: 3700 } });
    const quote = await refreshRates(NOW);
    expect(quote?.source).toBe("exchangerate-api.com");
    expect(quote?.rates.KES).toBe(129.1);
    expect(db.rateUpsert).toHaveBeenCalledWith(
      { base: "USD", quote: "KES", effectiveDate: "2026-12-11" },
      expect.objectContaining({ $set: expect.objectContaining({ rate: 129.1 }) }),
      { upsert: true },
    );
  });

  it("prefers the paid feed and flags currencies the free feed disagrees on", async () => {
    process.env.OPENEXCHANGERATES_APP_ID = "key";
    stubFeeds({ paid: { KES: 129, UGX: 3700 }, free: { KES: 129.2, UGX: 3900 } });
    const quote = await refreshRates(NOW);
    expect(quote?.source).toBe("openexchangerates.org");
    expect(quote?.rates.KES).toBe(129);
    expect(quote?.flagged).toEqual(["UGX"]);
    expect(db.create).toHaveBeenCalledWith(
      expect.objectContaining({ check: expect.objectContaining({ flagged: ["UGX"] }) }),
    );
  });

  it("returns null when no source answers", async () => {
    stubFeeds({});
    expect(await refreshRates(NOW)).toBeNull();
    expect(db.create).not.toHaveBeenCalled();
  });
});

describe("getRates", () => {
  const stored = (fetchedAt: Date) => ({
    rates: new Map([["KES", 128]]),
    source: "exchangerate-api.com",
    publishedAt: fetchedAt,
    fetchedAt,
  });

  it("serves a fresh snapshot without fetching", async () => {
    db.findOne.mockReturnValue(query(stored(new Date(NOW.getTime() - 60_000))));
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect((await getRates(NOW))?.rates.KES).toBe(128);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps the last rates, marked stale, when the feeds are down", async () => {
    db.findOne.mockReturnValue(query(stored(new Date(NOW.getTime() - 48 * 3_600_000))));
    stubFeeds({});
    const quote = await getRates(NOW);
    expect(quote?.rates.KES).toBe(128);
    expect(quote?.stale).toBe(true);
  });

  it("does not fetch when another instance holds the refresh", async () => {
    db.findOne.mockReturnValue(query(stored(new Date(NOW.getTime() - 48 * 3_600_000))));
    db.lock.mockRejectedValue({ code: 11000 });
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await getRates(NOW);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
