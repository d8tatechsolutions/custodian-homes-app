import { notifyListingFlagged } from "@/lib/broker-notify";
import { ListingFlag } from "@/models/ListingFlag";
import { MediaFingerprint } from "@/models/MediaFingerprint";

/**
 * Duplicate-photo detection for listings (fraud check before brokers or
 * owners publish the same photos on another property).
 *
 * Each photo gets a 64-bit difference hash: shrink to 9×8 greyscale and
 * record whether each pixel is brighter than its right neighbour. Re-encoded,
 * resized or lightly edited copies of a photo hash within a few bits of each
 * other; unrelated photos differ in about half the bits.
 *
 * Only images on our own upload hosts are fetched, so a listing can never
 * make the server request an arbitrary URL.
 */

export const MATCH_DISTANCE = 6;
const MAX_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8_000;
const ALLOWED_HOST = /(^|\.)(ufs\.sh|utfs\.io|uploadthing\.com)$/i;

export function isFingerprintableUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && ALLOWED_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

function popcount32(n: number): number {
  let v = n >>> 0;
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Number of differing bits between two 16-hex-char hashes. */
export function hammingDistance(a: string, b: string): number {
  if (!/^[0-9a-f]{16}$/i.test(a) || !/^[0-9a-f]{16}$/i.test(b)) return 64;
  const hi = Number.parseInt(a.slice(0, 8), 16) ^ Number.parseInt(b.slice(0, 8), 16);
  const lo = Number.parseInt(a.slice(8), 16) ^ Number.parseInt(b.slice(8), 16);
  return popcount32(hi) + popcount32(lo);
}

/** dHash of raw 9×8 greyscale pixels (row-major, 72 bytes) as 16 hex chars. */
export function dHashFromPixels(pixels: Uint8Array): string {
  if (pixels.length < 72) throw new Error("Expected 9x8 greyscale pixels");
  const words = [0, 0];
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const bit = pixels[row * 9 + col] > pixels[row * 9 + col + 1] ? 1 : 0;
      const index = row * 8 + col;
      const w = index < 32 ? 0 : 1;
      words[w] = ((words[w] << 1) | bit) >>> 0;
    }
  }
  return words.map((w) => w.toString(16).padStart(8, "0")).join("");
}

export async function fingerprintImage(url: string): Promise<string | null> {
  if (!isFingerprintableUrl(url)) return null;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "error",
    });
    if (!res.ok) return null;
    const length = Number(res.headers.get("content-length") ?? 0);
    if (length > MAX_BYTES) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength > MAX_BYTES) return null;
    const sharp = (await import("sharp")).default;
    const pixels = await sharp(buffer, { limitInputPixels: 40_000_000 })
      .greyscale()
      .resize(9, 8, { fit: "fill" })
      .raw()
      .toBuffer();
    return dHashFromPixels(new Uint8Array(pixels));
  } catch (error) {
    console.warn(
      "[fingerprint] could not hash an image:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

export interface FingerprintTarget {
  listingId: string;
  propertyId: string;
  urls: string[];
}

/** Most photos fingerprinted for one listing (properties allow up to 50). */
export const MAX_FINGERPRINT_PHOTOS = 50;
const FETCH_CONCURRENCY = 5;
/** Two photos in one listing this close are the same photo used twice. */
const REPEAT_DISTANCE = 2;

async function fingerprintWithRetry(url: string): Promise<string | null> {
  return (await fingerprintImage(url)) ?? (await fingerprintImage(url));
}

/** Runs `work` over `items`, at most `limit` at a time. */
async function inBatches<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

export interface PhotoFingerprints {
  /** url → hash for every photo that could be read. */
  hashes: Map<string, string>;
  /** Photos that could not be read (not on our upload host, gone, or not an image). */
  unreadable: string[];
  /** Photos that appear more than once in the same listing. */
  repeated: number;
}

/**
 * Fingerprints a listing's photos (several at a time, each retried once) and
 * stores them under the listing. A photo already fingerprinted anywhere on the
 * platform reuses its stored hash instead of being downloaded again.
 * Throws on database errors; the caller decides what that means.
 */
export async function fingerprintListingPhotos(
  target: FingerprintTarget,
): Promise<PhotoFingerprints> {
  const all = [...new Set(target.urls.map((u) => u.trim()).filter(Boolean))];
  const repeatedUrls = target.urls.length - all.length;
  const urls = all.filter(isFingerprintableUrl).slice(0, MAX_FINGERPRINT_PHOTOS);
  const unreadable = all.filter((u) => !urls.includes(u));
  const hashes = new Map<string, string>();
  if (urls.length > 0) {
    const known = (await MediaFingerprint.find({ url: { $in: urls } })
      .select("url hash listingId")
      .lean()) as { url: string; hash: string; listingId: string }[];
    const stored = new Set(known.filter((k) => k.listingId === target.listingId).map((k) => k.url));
    for (const k of known) {
      if (urls.includes(k.url) && !hashes.has(k.url)) hashes.set(k.url, k.hash);
    }

    const missing = urls.filter((u) => !hashes.has(u));
    const fresh = await inBatches(missing, FETCH_CONCURRENCY, fingerprintWithRetry);
    missing.forEach((url, i) => {
      const hash = fresh[i];
      if (hash) hashes.set(url, hash);
      else unreadable.push(url);
    });
    const toStore = urls.filter((u) => hashes.has(u) && !stored.has(u));
    if (toStore.length > 0) {
      await MediaFingerprint.bulkWrite(
        toStore.map((url) => ({
          updateOne: {
            filter: { listingId: target.listingId, url },
            update: { $set: { hash: hashes.get(url), propertyId: target.propertyId } },
            upsert: true,
          },
        })),
        { ordered: false },
      );
    }
  }

  // The same photo twice: identical urls, or two uploads of the same picture.
  const list = [...hashes.values()];
  let repeated = repeatedUrls;
  const counted = new Set<number>();
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      if (counted.has(j)) continue;
      if (hammingDistance(list[i], list[j]) <= REPEAT_DISTANCE) {
        counted.add(j);
        repeated += 1;
      }
    }
  }
  return { hashes, unreadable, repeated };
}

/**
 * Raises a flag for every photo near-identical to one on a DIFFERENT property
 * and returns the number of open flags on this listing (new and earlier ones;
 * flags the system admin dismissed stay dismissed). Throws on database errors.
 */
export async function flagDuplicatePhotos(
  target: FingerprintTarget,
  hashes: Map<string, string>,
): Promise<{ newFlags: number; openFlags: number; openPhotos: number }> {
  let newFlags = 0;
  if (hashes.size > 0) {
    const others = (await MediaFingerprint.find({ propertyId: { $ne: target.propertyId } })
      .select("url hash listingId propertyId")
      .limit(50_000)
      .lean()) as { url: string; hash: string; listingId: string; propertyId: string }[];
    const writes: Parameters<typeof ListingFlag.bulkWrite>[0] = [];
    for (const [url, hash] of hashes) {
      for (const other of others) {
        const distance = hammingDistance(hash, other.hash);
        if (distance > MATCH_DISTANCE) continue;
        writes.push({
          updateOne: {
            filter: { listingId: target.listingId, matchedListingId: other.listingId, url },
            update: {
              $setOnInsert: {
                kind: "duplicate_photo",
                propertyId: target.propertyId,
                matchedPropertyId: other.propertyId,
                matchedUrl: other.url,
                distance,
                status: "open",
              },
            },
            upsert: true,
          },
        });
      }
    }
    if (writes.length > 0) {
      const res = await ListingFlag.bulkWrite(writes, { ordered: false });
      newFlags = res.upsertedCount ?? 0;
    }
  }
  const open = (await ListingFlag.find({ listingId: target.listingId, status: "open" })
    .select("url")
    .lean()) as { url: string }[];
  return { newFlags, openFlags: open.length, openPhotos: new Set(open.map((f) => f.url)).size };
}

/**
 * Fingerprints a listing's photos and raises a flag for every near-identical
 * photo on a DIFFERENT property. Returns the number of new flags. Never throws:
 * a failure here must not block saving the listing.
 */
export async function checkListingPhotos(target: FingerprintTarget): Promise<number> {
  try {
    const { hashes } = await fingerprintListingPhotos(target);
    if (hashes.size === 0) return 0;
    const { newFlags } = await flagDuplicatePhotos(target, hashes);
    if (newFlags > 0) await notifyListingFlagged(target.listingId, newFlags);
    return newFlags;
  } catch (error) {
    console.error(
      "[fingerprint] listing check failed:",
      error instanceof Error ? error.message : error,
    );
    return 0;
  }
}
