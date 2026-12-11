/** @vitest-environment node */
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const chain = (value: unknown) => {
    const q = { select: () => q, limit: () => q, lean: () => Promise.resolve(value) };
    return q;
  };
  return {
    chain,
    /** Every stored photo, as the database would hold it. */
    rows: [] as Record<string, unknown>[],
    open: [] as { url: string }[],
    fpFind: vi.fn(),
    fpAggregate: vi.fn(),
    fpBulk: vi.fn(),
    flagBulk: vi.fn(),
    flagFind: vi.fn(),
  };
});

vi.mock("@/models/MediaFingerprint", () => ({
  MediaFingerprint: { find: m.fpFind, bulkWrite: m.fpBulk, aggregate: m.fpAggregate },
}));
vi.mock("@/models/ListingFlag", () => ({
  ListingFlag: { bulkWrite: m.flagBulk, find: m.flagFind },
}));
vi.mock("@/lib/broker-notify", () => ({ notifyListingFlagged: vi.fn() }));

import { fingerprintListingPhotos, flagDuplicatePhotos } from "./listing-fingerprint";

/** A made-up scene: blocks and circles placed by `seed`. */
async function scene(seed: number): Promise<Buffer> {
  let n = seed * 7919 + 13;
  const next = (max: number) => {
    n = (n * 1103515245 + 12345) % 2147483648;
    return Math.floor((n / 2147483648) * max);
  };
  const shapes = Array.from({ length: 45 }, () => {
    const fill = `rgb(${next(256)},${next(256)},${next(256)})`;
    return next(2)
      ? `<rect x="${next(760)}" y="${next(560)}" width="${20 + next(160)}" height="${20 + next(130)}" fill="${fill}"/>`
      : `<circle cx="${next(800)}" cy="${next(600)}" r="${10 + next(70)}" fill="${fill}"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#234"/><stop offset="1" stop-color="#eca"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/>${shapes.join("")}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

const A = "https://x.ufs.sh/f/a";
const B = "https://x.ufs.sh/f/b";
const ORIGINAL = "https://x.ufs.sh/f/original";
const files = new Map<string, Buffer>();

function serve() {
  const fetch = vi.fn(async (url: string) => {
    const file = files.get(url);
    return file ? new Response(new Uint8Array(file)) : new Response("", { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

beforeEach(() => {
  vi.clearAllMocks();
  files.clear();
  m.rows = [];
  m.open = [];
  m.fpFind.mockImplementation((filter: { url: { $in: string[] } }) =>
    m.chain(m.rows.filter((r) => filter.url.$in.includes(String(r.url)))),
  );
  // What the two indexes would return.
  m.fpAggregate.mockImplementation((stages: { $match?: Record<string, never> }[]) => {
    const match = stages[0].$match as unknown as {
      sha?: string;
      bands?: { $in: number[] };
      propertyId: { $ne: string };
    };
    const wanted = new Set(match.bands?.$in ?? []);
    const found = m.rows.filter(
      (r) =>
        r.propertyId !== match.propertyId.$ne &&
        (match.sha ? r.sha === match.sha : (r.bands as number[]).some((b) => wanted.has(b))),
    );
    return { option: () => Promise.resolve(found) };
  });
  m.fpBulk.mockImplementation(
    (ops: { updateOne: { filter: object; update: { $set: object } } }[]) => {
      for (const { updateOne } of ops)
        m.rows.push({ ...updateOne.filter, ...updateOne.update.$set });
      return Promise.resolve({});
    },
  );
  m.flagBulk.mockResolvedValue({ upsertedCount: 1 });
  m.flagFind.mockImplementation(() => m.chain(m.open));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The original is on property p1; is this copy, on p2, found? */
async function caught(copy: Buffer): Promise<boolean> {
  files.set(ORIGINAL, await scene(1));
  files.set(A, copy);
  serve();
  await fingerprintListingPhotos({ listingId: "p:p1", propertyId: "p1", urls: [ORIGINAL] });
  const mine = { listingId: "p:p2", propertyId: "p2", urls: [A] };
  const { hashes } = await fingerprintListingPhotos(mine);
  await flagDuplicatePhotos(mine, hashes);
  return m.flagBulk.mock.calls.length > 0;
}

describe("finding a copied photo", () => {
  const copies: [string, (file: Buffer) => Promise<Buffer>][] = [
    ["the same file", async (f) => f],
    ["smaller and re-saved", (f) => sharp(f).resize(420).jpeg({ quality: 45 }).toBuffer()],
    ["in black and white", (f) => sharp(f).greyscale().jpeg().toBuffer()],
    ["darker", (f) => sharp(f).linear(0.65, 5).jpeg().toBuffer()],
    ["mirrored", (f) => sharp(f).flop().jpeg().toBuffer()],
    ["turned on its side", (f) => sharp(f).rotate(90).jpeg().toBuffer()],
    [
      "cropped",
      (f) => sharp(f).extract({ left: 64, top: 48, width: 672, height: 504 }).jpeg().toBuffer(),
    ],
    [
      "cut to a square",
      (f) => sharp(f).extract({ left: 100, top: 0, width: 600, height: 600 }).jpeg().toBuffer(),
    ],
    [
      "in a white frame",
      (f) =>
        sharp(f)
          .extend({ top: 50, bottom: 50, left: 50, right: 50, background: "#fff" })
          .jpeg()
          .toBuffer(),
    ],
    [
      "in a phone screenshot",
      (f) => sharp(f).extend({ top: 300, bottom: 500, background: "#111" }).jpeg().toBuffer(),
    ],
    [
      "with a banner across it",
      (f) =>
        sharp(f)
          .composite([
            {
              input: Buffer.from(
                '<svg width="800" height="600"><rect y="510" width="800" height="90" fill="#063"/></svg>',
              ),
            },
          ])
          .jpeg()
          .toBuffer(),
    ],
  ];
  for (const [name, change] of copies) {
    it(name, async () => {
      expect(await caught(await change(await scene(1)))).toBe(true);
    });
  }

  it("leaves other pictures alone", async () => {
    for (let seed = 2; seed < 12; seed += 1) {
      m.rows = [];
      expect(await caught(await scene(seed))).toBe(false);
    }
  });

  it("never matches two different plain pictures", async () => {
    files.set(
      ORIGINAL,
      await sharp({
        create: { width: 400, height: 300, channels: 3, background: "#eee" },
      })
        .jpeg()
        .toBuffer(),
    );
    files.set(
      A,
      await sharp({
        create: { width: 400, height: 300, channels: 3, background: "#ddd" },
      })
        .jpeg()
        .toBuffer(),
    );
    serve();
    await fingerprintListingPhotos({ listingId: "p:p1", propertyId: "p1", urls: [ORIGINAL] });
    const mine = { listingId: "p:p2", propertyId: "p2", urls: [A] };
    const { hashes } = await fingerprintListingPhotos(mine);
    await flagDuplicatePhotos(mine, hashes);
    expect(m.flagBulk).not.toHaveBeenCalled();
  });

  it("does not flag the home's own photos", async () => {
    files.set(ORIGINAL, await scene(1));
    serve();
    const own = { listingId: "p:p1", propertyId: "p1", urls: [ORIGINAL] };
    const { hashes } = await fingerprintListingPhotos(own);
    await flagDuplicatePhotos(own, hashes);
    expect(m.flagBulk).not.toHaveBeenCalled();
  });
});

describe("fingerprintListingPhotos", () => {
  it("reuses a photo's stored fingerprint instead of downloading it again", async () => {
    files.set(A, await scene(1));
    const fetch = serve();
    await fingerprintListingPhotos({ listingId: "p:p1", propertyId: "p1", urls: [A] });
    expect(fetch).toHaveBeenCalledTimes(1);
    const again = await fingerprintListingPhotos({
      listingId: "sl:1",
      propertyId: "p1",
      urls: [A],
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(again.hashes.size).toBe(1);
    // Stored under this listing too, so later checks find them.
    expect(m.rows.map((r) => r.listingId)).toEqual(["p:p1", "sl:1"]);
  });

  it("counts photos it cannot read, after one retry, and never fetches other hosts", async () => {
    const fetch = serve();
    const result = await fingerprintListingPhotos({
      listingId: "sl:1",
      propertyId: "p1",
      urls: [A, "https://evil.example.com/x.jpg"],
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.unreadable.sort()).toEqual(["https://evil.example.com/x.jpg", A].sort());
  });

  it("finds the same photo used twice in one listing", async () => {
    const file = await scene(1);
    files.set(A, file);
    files.set(B, await sharp(file).resize(500).jpeg({ quality: 60 }).toBuffer());
    serve();
    const both = { listingId: "sl:1", propertyId: "p1", urls: [A, B] };
    expect((await fingerprintListingPhotos(both)).repeated).toBe(1);
    expect((await fingerprintListingPhotos({ ...both, urls: [A, A] })).repeated).toBe(1);
  });
});

describe("flagDuplicatePhotos", () => {
  it("counts the open flags, once per photo", async () => {
    m.open = [{ url: A }, { url: A }];
    const result = await flagDuplicatePhotos(
      { listingId: "x", propertyId: "p", urls: [] },
      new Map(),
    );
    expect(result).toEqual({ newFlags: 0, openFlags: 2, openPhotos: 1 });
  });
});
