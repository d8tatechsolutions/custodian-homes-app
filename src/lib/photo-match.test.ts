import { describe, expect, it } from "vitest";
import {
  BASE,
  bitsApart,
  closest,
  fromHex,
  hashPhoto,
  indexBands,
  lookupBands,
  lookupHashes,
  overlapScore,
  SAME_PICTURE,
  toHex,
} from "./photo-match";

/** A made-up picture: waves and boxes placed by `seed`. */
function picture(seed: number): Uint8Array {
  const px = new Uint8Array(BASE * BASE);
  let n = seed * 7919 + 13;
  const next = (max: number) => {
    n = (n * 1103515245 + 12345) % 2147483648;
    return Math.floor((n / 2147483648) * max);
  };
  for (let i = 0; i < px.length; i += 1) px[i] = 90 + ((i % BASE) + Math.floor(i / BASE)) / 8;
  for (let s = 0; s < 40; s += 1) {
    const [l, t, w, h, shade] = [next(230), next(230), 8 + next(60), 8 + next(60), next(256)];
    for (let y = t; y < Math.min(BASE, t + h); y += 1)
      for (let x = l; x < Math.min(BASE, l + w); x += 1) px[y * BASE + x] = shade;
  }
  return px;
}

const last = BASE - 1;
const turns: Record<string, (x: number, y: number) => [number, number]> = {
  mirrored: (x, y) => [last - x, y],
  "upside down, mirrored": (x, y) => [x, last - y],
  "half a turn": (x, y) => [last - x, last - y],
  "a quarter turn one way": (x, y) => [y, last - x],
  "a quarter turn the other way": (x, y) => [last - y, x],
};

describe("photo matching", () => {
  const original = picture(1);
  const hashes = hashPhoto(original);

  for (const [name, from] of Object.entries(turns)) {
    it(`finds and confirms a copy ${name}`, () => {
      const copy = new Uint8Array(BASE * BASE);
      for (let y = 0; y < BASE; y += 1)
        for (let x = 0; x < BASE; x += 1) {
          const [sx, sy] = from(x, y);
          copy[y * BASE + x] = original[sy * BASE + sx];
        }
      const own = hashPhoto(copy);
      const best = closest(
        lookupHashes(own),
        hashes.map((h) => h.bits),
      );
      expect(best.distance).toBeLessThan(12);
      // The turn it names really lines the two pictures up.
      expect(overlapScore(copy, original, best.turn)).toBeGreaterThan(0.95);
      const stored = new Set(indexBands(hashes));
      expect(lookupBands(own).some((b) => stored.has(b))).toBe(true);
    });
  }

  it("keeps different pictures apart", () => {
    for (let seed = 2; seed < 8; seed += 1) {
      const other = picture(seed);
      const best = closest(
        lookupHashes(hashPhoto(other)),
        hashes.map((h) => h.bits),
      );
      expect(best.distance).toBeGreaterThan(60);
      expect(overlapScore(other, original)).toBeLessThan(SAME_PICTURE);
    }
  });

  it("keeps hashes as text and back", () => {
    const hex = toHex(hashes[0].bits);
    expect(hex).toHaveLength(64);
    expect(bitsApart(fromHex(hex) as Uint8Array, hashes[0].bits)).toBe(0);
    expect(fromHex("0000000000000000")).toBeNull();
  });

  it("keeps index entries within whole-number range, and few of them", () => {
    const bands = indexBands(hashes);
    expect(bands.length).toBeLessThanOrEqual(130);
    expect(bands.every((b) => Number.isInteger(b) && b >= 0 && b < 2 ** 31)).toBe(true);
    const look = lookupBands(hashes);
    expect(look.every((b) => Number.isInteger(b) && b >= 0 && b < 10 * 2 ** 24)).toBe(true);
  });
});
