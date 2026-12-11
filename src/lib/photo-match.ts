/**
 * Recognising the same photo after someone has changed it (user decision
 * 2026-12-11: the duplicate-photo check must be very effective, and stay fast
 * with millions of photos).
 *
 * Two steps:
 *
 * 1. FIND. Each photo gets thirteen 256-bit hashes: the whole picture and
 *    twelve crops. A hash is the sign of 16×16 low cosine frequencies, so resizing,
 *    re-compressing, brightness and filters barely change it, and mirrored or
 *    turned copies are worked out from its bits alone. Hashes are cut into
 *    short bands kept in a database index: a copy shares a band with the
 *    original, so a lookup reads a handful of rows however many are stored.
 * 2. CONFIRM. The few photos found are laid over each other, small and grey,
 *    to find the best overlap (crops, borders, logos on top). Only pictures
 *    that really line up count, so two different homes are not confused.
 *
 * Pure: no database and no network here (see `lib/listing-fingerprint`).
 */

/** Raise when a change makes stored hashes useless; older rows are then redone. */
export const FINGERPRINT_VERSION = 2;

export const HASH_BITS = 256;
const HASH_BYTES = HASH_BITS / 8;
const N = 16;
/** Side of the square every crop is shrunk to before hashing. */
const S = 64;
/** Side of the square grey picture everything is worked out from. */
export const BASE = 256;

const BANDS = 10;
const BAND_BITS = 24;
/** Least certain bits per band; a lookup also tries every mix of them flipped. */
const WEAK_BITS = 3;

/** Fractions of the picture: left, top, right, bottom. */
const CROPS: readonly [number, number, number, number][] = [
  [0, 0, 1, 1],
  [0.08, 0.08, 0.92, 0.92],
  [0.16, 0.16, 0.84, 0.84],
  [0, 0, 1, 0.84],
  [0, 0.16, 1, 1],
  [0, 0, 0.84, 1],
  [0.16, 0, 1, 1],
  [0, 0, 0.75, 0.75],
  [0.25, 0, 1, 0.75],
  [0, 0.25, 0.75, 1],
  [0.25, 0.25, 1, 1],
  [0.125, 0, 0.875, 1],
  [0, 0.125, 1, 0.875],
];

export interface PhotoHash {
  bits: Uint8Array;
  /** The least certain bits of every band; a lookup also tries them flipped. */
  weak: Uint8Array;
}

// ── hashing ──

const DCT = (() => {
  const table = new Float64Array(N * S);
  for (let f = 0; f < N; f += 1) {
    for (let x = 0; x < S; x += 1) {
      table[f * S + x] = Math.cos((Math.PI * (2 * x + 1) * (f + 1)) / (2 * S));
    }
  }
  return table;
})();

/** Bilinear read of a square grey picture. */
function sample(px: ArrayLike<number>, side: number, x: number, y: number): number {
  const cx = Math.min(Math.max(x, 0), side - 1);
  const cy = Math.min(Math.max(y, 0), side - 1);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(x0 + 1, side - 1);
  const y1 = Math.min(y0 + 1, side - 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const top = px[y0 * side + x0] * (1 - fx) + px[y0 * side + x1] * fx;
  const low = px[y1 * side + x0] * (1 - fx) + px[y1 * side + x1] * fx;
  return top * (1 - fy) + low * fy;
}

/** A crop of the base picture, shrunk to `out`×`out` by averaging. */
function shrink(
  px: ArrayLike<number>,
  side: number,
  crop: readonly [number, number, number, number],
  out: number,
): Float64Array {
  const result = new Float64Array(out * out);
  const [l, t, r, b] = crop;
  const taps = 3;
  for (let y = 0; y < out; y += 1) {
    for (let x = 0; x < out; x += 1) {
      let sum = 0;
      for (let j = 0; j < taps; j += 1) {
        for (let i = 0; i < taps; i += 1) {
          const u = l + ((x + (i + 0.5) / taps) / out) * (r - l);
          const v = t + ((y + (j + 0.5) / taps) / out) * (b - t);
          sum += sample(px, side, u * side - 0.5, v * side - 0.5);
        }
      }
      result[y * out + x] = sum / (taps * taps);
    }
  }
  return result;
}

const getBit = (bytes: Uint8Array, i: number) => (bytes[i >> 3] >> (i & 7)) & 1;
const setBit = (bytes: Uint8Array, i: number) => {
  bytes[i >> 3] |= 1 << (i & 7);
};

function hashSquare(px: Float64Array): PhotoHash {
  const rows = new Float64Array(N * S);
  for (let f = 0; f < N; f += 1) {
    for (let y = 0; y < S; y += 1) {
      let sum = 0;
      for (let x = 0; x < S; x += 1) sum += px[y * S + x] * DCT[f * S + x];
      rows[f * S + y] = sum;
    }
  }
  const coef = new Float64Array(HASH_BITS);
  for (let v = 0; v < N; v += 1) {
    for (let u = 0; u < N; u += 1) {
      let sum = 0;
      for (let y = 0; y < S; y += 1) sum += rows[u * S + y] * DCT[v * S + y];
      coef[v * N + u] = sum;
    }
  }
  const bits = new Uint8Array(HASH_BYTES);
  const weak = new Uint8Array(HASH_BYTES);
  for (let i = 0; i < HASH_BITS; i += 1) if (coef[i] > 0) setBit(bits, i);
  for (let band = 0; band < BANDS; band += 1) {
    const order = bandPositions(band)
      .slice()
      .sort((a, b) => Math.abs(coef[a]) - Math.abs(coef[b]));
    for (const bit of order.slice(0, WEAK_BITS)) setBit(weak, bit);
  }
  return { bits, weak };
}

/** The hashes of a `BASE`×`BASE` grey picture. */
export function hashPhoto(base: ArrayLike<number>): PhotoHash[] {
  return CROPS.map((crop) => hashSquare(shrink(base, BASE, crop, S)));
}

/** True for a picture with almost nothing in it (a blank wall, a plain colour). */
export function isLowDetail(base: ArrayLike<number>): boolean {
  let sum = 0;
  const step = 4;
  let count = 0;
  for (let y = 0; y < BASE - step; y += step) {
    for (let x = 0; x < BASE - step; x += step) {
      const here = base[y * BASE + x];
      sum +=
        Math.abs(here - base[y * BASE + x + step]) + Math.abs(here - base[(y + step) * BASE + x]);
      count += 2;
    }
  }
  return sum / count < 1.2;
}

// ── mirrored and turned copies, from the bits ──

type Turn = "mirror" | "flip" | "half" | "left" | "right";

/** Mirroring negates the odd frequencies; a quarter turn also swaps x and y. */
function turned(hash: PhotoHash, turn: Turn): PhotoHash {
  const bits = new Uint8Array(HASH_BYTES);
  const weak = new Uint8Array(HASH_BYTES);
  for (let v = 0; v < N; v += 1) {
    for (let u = 0; u < N; u += 1) {
      const swap = turn === "left" || turn === "right";
      const from = swap ? u * N + v : v * N + u;
      // Frequencies are u+1, v+1: an odd frequency has an even index.
      const mirrorX = turn === "mirror" || turn === "half" || turn === "right";
      const mirrorY = turn === "flip" || turn === "half" || turn === "left";
      const negate = (mirrorX && u % 2 === 0 ? 1 : 0) ^ (mirrorY && v % 2 === 0 ? 1 : 0);
      const to = v * N + u;
      if (getBit(hash.bits, from) ^ negate) setBit(bits, to);
      if (getBit(hash.weak, from)) setBit(weak, to);
    }
  }
  return { bits, weak };
}

/** Every way the photo may have been turned before being used again. */
export function lookupHashes(
  hashes: readonly PhotoHash[],
): { hash: PhotoHash; turn: Turn | null }[] {
  const out: { hash: PhotoHash; turn: Turn | null }[] = [];
  for (const hash of hashes) {
    out.push({ hash, turn: null }, { hash: turned(hash, "mirror"), turn: "mirror" });
  }
  if (hashes[0]) {
    for (const turn of ["flip", "half", "left", "right"] as const) {
      out.push({ hash: turned(hashes[0], turn), turn });
    }
  }
  return out;
}

// ── the index ──

/**
 * Bits of one band. Bands mix high and low frequencies, spread so that a
 * change to one part of the spectrum cannot break every band.
 */
const POSITIONS: number[][] = (() => {
  const order = Array.from({ length: HASH_BITS }, (_, i) => i).sort(
    (a, b) => Math.floor(a / N) + (a % N) - (Math.floor(b / N) + (b % N)) || a - b,
  );
  const bands: number[][] = Array.from({ length: BANDS }, () => []);
  // The lowest frequencies are the steadiest: the first bands are made of them.
  order.slice(0, BANDS * BAND_BITS).forEach((bit, i) => {
    bands[Math.floor(i / BAND_BITS)].push(bit);
  });
  return bands;
})();

function bandPositions(band: number): number[] {
  return POSITIONS[band];
}

function bandValue(hash: Uint8Array, band: number): number {
  let value = 0;
  for (const bit of POSITIONS[band]) value = (value << 1) | getBit(hash, bit);
  return band * 2 ** BAND_BITS + value;
}

/** The index entries stored for a photo. */
export function indexBands(hashes: readonly PhotoHash[]): number[] {
  const out = new Set<number>();
  for (const { bits } of hashes) {
    for (let band = 0; band < BANDS; band += 1) out.add(bandValue(bits, band));
  }
  return [...out];
}

/** The index entries to look for: each band as it is, and with its weakest bits flipped. */
export function lookupBands(hashes: readonly PhotoHash[]): number[] {
  const out = new Set<number>();
  for (const { hash } of lookupHashes(hashes)) {
    for (let band = 0; band < BANDS; band += 1) {
      const value = bandValue(hash.bits, band);
      const flips = POSITIONS[band]
        .map((bit, i) => (getBit(hash.weak, bit) ? 1 << (BAND_BITS - 1 - i) : 0))
        .filter(Boolean)
        .slice(0, WEAK_BITS);
      for (let mix = 0; mix < 1 << flips.length; mix += 1) {
        let flipped = 0;
        flips.forEach((flip, i) => {
          if (mix & (1 << i)) flipped |= flip;
        });
        // The band number sits above the value's bits, so flipping stays inside the band.
        out.add(band * 2 ** BAND_BITS + ((value - band * 2 ** BAND_BITS) ^ flipped));
      }
    }
  }
  return [...out];
}

// ── comparing ──

const POPCOUNT = Uint8Array.from({ length: 256 }, (_, i) => {
  let n = 0;
  for (let v = i; v; v >>= 1) n += v & 1;
  return n;
});

export function bitsApart(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < HASH_BYTES; i += 1) n += POPCOUNT[a[i] ^ b[i]];
  return n;
}

export function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

export function fromHex(hex: string): Uint8Array | null {
  return /^[0-9a-f]{64}$/i.test(hex) ? Uint8Array.from(Buffer.from(hex, "hex")) : null;
}

/** The closest any version of photo A comes to any crop of photo B, and how A was turned. */
export function closest(
  a: readonly { hash: PhotoHash; turn: Turn | null }[],
  b: readonly Uint8Array[],
): { distance: number; turn: Turn | null } {
  let distance = HASH_BITS;
  let turn: Turn | null = null;
  for (const one of a) {
    for (const other of b) {
      const d = bitsApart(one.hash.bits, other);
      if (d < distance) {
        distance = d;
        turn = one.turn;
      }
    }
  }
  return { distance, turn };
}

/** This close, two photos are the same without looking further. */
export const SURE_DISTANCE = 50;
/** Further apart than this, two photos are never compared. */
export const MAYBE_DISTANCE = 100;

// ── confirming ──

function turnPicture(px: ArrayLike<number>, turn: Turn | null): ArrayLike<number> {
  if (!turn) return px;
  const out = new Uint8Array(BASE * BASE);
  const last = BASE - 1;
  for (let y = 0; y < BASE; y += 1) {
    for (let x = 0; x < BASE; x += 1) {
      let sx = x;
      let sy = y;
      if (turn === "mirror") sx = last - x;
      else if (turn === "flip") sy = last - y;
      else if (turn === "half") {
        sx = last - x;
        sy = last - y;
      } else if (turn === "left") {
        sx = last - y;
        sy = x;
      } else {
        sx = y;
        sy = last - x;
      }
      out[y * BASE + x] = px[sy * BASE + sx];
    }
  }
  return out;
}

const BLOCKS = 4;
const EDGES = [0, 0.09, 0.18, 0.27];

/**
 * A block with its average and its slope taken out, so a smooth sky or wall
 * leaves nothing and only real detail is compared.
 */
function detail(px: Float64Array, side: number, left: number, top: number, size: number) {
  const mid = (size - 1) / 2;
  let mean = 0;
  let gx = 0;
  let gy = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const p = px[(top + y) * side + left + x];
      mean += p;
      gx += p * (x - mid);
      gy += p * (y - mid);
    }
  }
  const n = size * size;
  const spread = (n * (size * size - 1)) / 12;
  mean /= n;
  gx /= spread;
  gy /= spread;
  const out = new Float64Array(n);
  let power = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const v = px[(top + y) * side + left + x] - mean - gx * (x - mid) - gy * (y - mid);
      out[y * size + x] = v;
      power += v * v;
    }
  }
  return { out, power, n };
}

/** Average squared detail below which a block is plain sky, wall or water. */
const PLAIN = 12;
const MIN_BLOCKS = 6;

/** How well two equal-sized squares agree, block by block (a logo spoils only its own block). */
function agreement(a: Float64Array, b: Float64Array, side: number): number {
  const size = side / BLOCKS;
  const scores: number[] = [];
  for (let by = 0; by < BLOCKS; by += 1) {
    for (let bx = 0; bx < BLOCKS; bx += 1) {
      const p = detail(a, side, bx * size, by * size, size);
      const q = detail(b, side, bx * size, by * size, size);
      if (p.power < p.n * PLAIN && q.power < q.n * PLAIN) continue;
      let dot = 0;
      for (let i = 0; i < p.n; i += 1) dot += p.out[i] * q.out[i];
      scores.push(dot / Math.sqrt(p.power * q.power + 1));
    }
  }
  if (scores.length < MIN_BLOCKS) return 0;
  scores.sort((x, y) => x - y);
  return scores[Math.floor(scores.length / 2)];
}

/**
 * The best overlap of `part` inside `whole` (0 to 1): every window that cuts
 * up to a quarter off each side, then finer steps around the best one.
 */
function bestOverlap(part: ArrayLike<number>, whole: ArrayLike<number>): number {
  const coarse = 32;
  const small = shrink(part, BASE, [0, 0, 1, 1], coarse);
  const wholeSmall = shrink(whole, BASE, [0, 0, 1, 1], 96);
  let best = 0;
  let at: [number, number, number, number] = [0, 0, 1, 1];
  const at32 = (crop: [number, number, number, number]) => {
    const out = new Float64Array(coarse * coarse);
    const [l, t, r, b] = crop;
    for (let y = 0; y < coarse; y += 1) {
      for (let x = 0; x < coarse; x += 1) {
        out[y * coarse + x] = sample(
          wholeSmall,
          96,
          (l + ((x + 0.5) / coarse) * (r - l)) * 96 - 0.5,
          (t + ((y + 0.5) / coarse) * (b - t)) * 96 - 0.5,
        );
      }
    }
    return out;
  };
  const attempt = (crop: [number, number, number, number]) => {
    if (crop.some((v) => v < -0.001 || v > 1.001)) return;
    const score = agreement(small, at32(crop), coarse);
    if (score > best) {
      best = score;
      at = crop;
    }
  };
  for (const l of EDGES)
    for (const t of EDGES)
      for (const r of EDGES) for (const b of EDGES) attempt([l, t, 1 - r, 1 - b]);
  for (const step of [0.045, 0.022, 0.011]) {
    for (let round = 0; round < 2; round += 1) {
      const from = at;
      for (let edge = 0; edge < 4; edge += 1) {
        for (const sign of [-1, 1]) {
          const next = [...from] as [number, number, number, number];
          next[edge] += sign * step;
          attempt(next);
        }
      }
      for (const sign of [-1, 1]) {
        attempt([from[0] + sign * step, from[1], from[2] + sign * step, from[3]]);
        attempt([from[0], from[1] + sign * step, from[2], from[3] + sign * step]);
      }
    }
  }
  return best;
}

/** Overlap score (0 to 1) of two base pictures, A turned as `closest` said. */
export function overlapScore(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  turn: Turn | null = null,
): number {
  const x = turnPicture(a, turn);
  return Math.max(bestOverlap(x, b), bestOverlap(b, x));
}

/** At or above this overlap two photos are the same picture. */
export const SAME_PICTURE = 0.72;
