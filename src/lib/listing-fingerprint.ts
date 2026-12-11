import { createHash } from "node:crypto";
import type { PipelineStage } from "mongoose";
import { notifyListingFlagged } from "@/lib/broker-notify";
import {
  BASE,
  bitsApart,
  closest,
  FINGERPRINT_VERSION,
  fromHex,
  hashPhoto,
  indexBands,
  isLowDetail,
  lookupBands,
  lookupHashes,
  MAYBE_DISTANCE,
  overlapScore,
  type PhotoHash,
  SAME_PICTURE,
  SURE_DISTANCE,
  toHex,
} from "@/lib/photo-match";
import { ListingFlag } from "@/models/ListingFlag";
import { MediaFingerprint } from "@/models/MediaFingerprint";

/**
 * Duplicate-photo detection for listings (fraud check before brokers or
 * owners publish the same photos on another property).
 *
 * Every photo is stored with the hashes of `lib/photo-match` and looked up
 * through database indexes: the exact file (`sha`), then changed copies
 * (`bands`). The few rows found are compared, and the photos themselves laid
 * over each other, before anything is flagged. It finds copies that were
 * resized, re-saved, recoloured, mirrored, turned, cropped, framed, shown in
 * a screenshot or covered with a logo, and reads only a handful of rows
 * however many photos the platform holds.
 *
 * Only images on our own upload hosts are fetched, so a listing can never
 * make the server request an arbitrary URL.
 */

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

/** What is kept about a photo. */
export interface Fingerprint {
  /** SHA-256 of the file: an untouched copy. */
  sha: string;
  hashes: PhotoHash[];
  /** Almost nothing in the picture: only exact copies are matched. */
  plain: boolean;
}

interface StoredPhoto {
  url: string;
  sha: string;
  hashes?: string[];
  weak?: string[];
  listingId: string;
  propertyId: string;
}

/** Reads the body, giving up once it is larger than allowed. */
async function readCapped(res: Response): Promise<Buffer | null> {
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
  if (!res.body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function download(url: string): Promise<Buffer | null> {
  if (!isFingerprintableUrl(url)) return null;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "error",
  });
  return res.ok ? readCapped(res) : null;
}

/** Plain frames (white borders, the black bars of a screenshot) are cut off if this much is left. */
const MIN_LEFT_AFTER_TRIM = 0.2;

/** The picture as a small grey square: turned upright, plain frame cut off. */
export async function greyBase(file: Buffer): Promise<Uint8Array> {
  const sharp = (await import("sharp")).default;
  const upright = await sharp(file, { limitInputPixels: 40_000_000 })
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
    .greyscale()
    .png({ compressionLevel: 0 })
    .toBuffer({ resolveWithObject: true });
  let picture = upright.data;
  try {
    const trimmed = await sharp(upright.data)
      .trim({ threshold: 14 })
      .png({ compressionLevel: 0 })
      .toBuffer({ resolveWithObject: true });
    if (
      trimmed.info.width >= upright.info.width * MIN_LEFT_AFTER_TRIM &&
      trimmed.info.height >= upright.info.height * MIN_LEFT_AFTER_TRIM
    ) {
      picture = trimmed.data;
    }
  } catch {
    // Nothing but frame: use the picture as it is.
  }
  const pixels = await sharp(picture)
    .greyscale()
    .resize(BASE, BASE, { fit: "fill" })
    .raw()
    .toBuffer();
  return new Uint8Array(pixels);
}

export async function fingerprintFile(file: Buffer): Promise<Fingerprint> {
  const base = await greyBase(file);
  return {
    sha: createHash("sha256").update(file).digest("hex"),
    hashes: hashPhoto(base),
    plain: isLowDetail(base),
  };
}

export async function fingerprintImage(url: string): Promise<Fingerprint | null> {
  if (!isFingerprintableUrl(url)) return null;
  try {
    const file = await download(url);
    return file ? await fingerprintFile(file) : null;
  } catch (error) {
    console.warn(
      "[fingerprint] could not hash an image:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

function toRow(print: Fingerprint) {
  return {
    hash: toHex(print.hashes[0].bits),
    sha: print.sha,
    hashes: print.hashes.map((h) => toHex(h.bits)),
    weak: print.hashes.map((h) => toHex(h.weak)),
    // A plain picture looks like every other plain picture: never indexed.
    bands: print.plain ? [] : indexBands(print.hashes),
    plain: print.plain,
    version: FINGERPRINT_VERSION,
  };
}

function restored(row: {
  sha?: string;
  hashes?: string[];
  weak?: string[];
  plain?: boolean;
}): Fingerprint | null {
  const hashes: PhotoHash[] = [];
  for (let i = 0; i < (row.hashes?.length ?? 0); i += 1) {
    const bits = fromHex(row.hashes?.[i] ?? "");
    const weak = fromHex(row.weak?.[i] ?? "");
    if (bits && weak) hashes.push({ bits, weak });
  }
  return row.sha && hashes.length > 0 ? { sha: row.sha, hashes, plain: Boolean(row.plain) } : null;
}

export interface FingerprintTarget {
  listingId: string;
  propertyId: string;
  urls: string[];
}

/** Most photos fingerprinted for one listing (properties allow up to 50). */
export const MAX_FINGERPRINT_PHOTOS = 50;
const FETCH_CONCURRENCY = 5;
/** Two photos in one listing this close (of 256 bits) are the same photo used twice. */
const REPEAT_DISTANCE = 14;

async function fingerprintWithRetry(url: string): Promise<Fingerprint | null> {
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
  /** url → fingerprint for every photo that could be read. */
  hashes: Map<string, Fingerprint>;
  /** Photos that could not be read (not on our upload host, gone, or not an image). */
  unreadable: string[];
  /** Photos that appear more than once in the same listing. */
  repeated: number;
}

function samePhoto(a: Fingerprint, b: Fingerprint): boolean {
  if (a.sha === b.sha) return true;
  if (a.plain || b.plain) return false;
  return bitsApart(a.hashes[0].bits, b.hashes[0].bits) <= REPEAT_DISTANCE;
}

/**
 * Fingerprints a listing's photos (several at a time, each retried once) and
 * stores them under the listing. A photo already fingerprinted anywhere on the
 * platform reuses its stored fingerprint instead of being downloaded again.
 * Throws on database errors; the caller decides what that means.
 */
export async function fingerprintListingPhotos(
  target: FingerprintTarget,
): Promise<PhotoFingerprints> {
  const all = [...new Set(target.urls.map((u) => u.trim()).filter(Boolean))];
  const repeatedUrls = target.urls.length - all.length;
  const urls = all.filter(isFingerprintableUrl).slice(0, MAX_FINGERPRINT_PHOTOS);
  const unreadable = all.filter((u) => !urls.includes(u));
  const hashes = new Map<string, Fingerprint>();
  if (urls.length > 0) {
    const known = (await MediaFingerprint.find({
      url: { $in: urls },
      version: FINGERPRINT_VERSION,
    })
      .select("url sha hashes weak plain listingId")
      .lean()) as (Parameters<typeof restored>[0] & { url: string; listingId: string })[];
    const stored = new Set(known.filter((k) => k.listingId === target.listingId).map((k) => k.url));
    for (const k of known) {
      if (!urls.includes(k.url) || hashes.has(k.url)) continue;
      const print = restored(k);
      if (print) hashes.set(k.url, print);
    }

    const missing = urls.filter((u) => !hashes.has(u));
    const fresh = await inBatches(missing, FETCH_CONCURRENCY, fingerprintWithRetry);
    missing.forEach((url, i) => {
      const print = fresh[i];
      if (print) hashes.set(url, print);
      else unreadable.push(url);
    });
    const toStore = urls.filter((u) => hashes.has(u) && !stored.has(u));
    if (toStore.length > 0) {
      await MediaFingerprint.bulkWrite(
        toStore.flatMap((url) => {
          const print = hashes.get(url);
          if (!print) return [];
          return [
            {
              updateOne: {
                filter: { listingId: target.listingId, url },
                update: { $set: { ...toRow(print), propertyId: target.propertyId } },
                upsert: true,
              },
            },
          ];
        }),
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
      if (samePhoto(list[i], list[j])) {
        counted.add(j);
        repeated += 1;
      }
    }
  }
  return { hashes, unreadable, repeated };
}

export interface PhotoMatch {
  url: string;
  other: { url: string; listingId: string; propertyId: string };
  /** Differing bits (0 = identical). */
  distance: number;
}

/** Rows read for one photo, and photos laid over it, at most. */
const MAX_ROWS = 3_000;
const MAX_CONFIRM = 6;
/** Properties flagged for one photo, at most (one is enough to send it to a person). */
const MAX_MATCHES_PER_PHOTO = 10;
const LOOKUP_MS = 5_000;

const ROW_FIELDS = { _id: 0, url: 1, sha: 1, hashes: 1, listingId: 1, propertyId: 1 } as const;

async function lookup(match: Record<string, unknown>): Promise<StoredPhoto[]> {
  const stages: PipelineStage[] = [
    { $match: match },
    { $limit: MAX_ROWS },
    { $project: ROW_FIELDS },
  ];
  return MediaFingerprint.aggregate(stages).option({ maxTimeMS: LOOKUP_MS });
}

async function pictureOf(url: string, seen: Map<string, Promise<Uint8Array | null>>) {
  const known = seen.get(url);
  if (known) return known;
  const loading = download(url)
    .then((file) => (file ? greyBase(file) : null))
    .catch(() => null);
  seen.set(url, loading);
  return loading;
}

/** Photos on OTHER properties that are the same picture as this one. */
async function findCopies(
  url: string,
  print: Fingerprint,
  propertyId: string,
  pictures: Map<string, Promise<Uint8Array | null>>,
): Promise<PhotoMatch[]> {
  const elsewhere = { propertyId: { $ne: propertyId } };
  const matches = new Map<string, PhotoMatch>();
  const add = (row: StoredPhoto, distance: number) => {
    const key = `${row.listingId} ${row.url}`;
    if (matches.size < MAX_MATCHES_PER_PHOTO && !matches.has(key)) {
      const { listingId, url: otherUrl } = row;
      matches.set(key, {
        url,
        other: { url: otherUrl, listingId, propertyId: row.propertyId },
        distance,
      });
    }
  };

  for (const row of await lookup({ sha: print.sha, ...elsewhere })) add(row, 0);
  if (print.plain) return [...matches.values()];

  const rows = await lookup({ bands: { $in: lookupBands(print.hashes) }, ...elsewhere });
  const versions = lookupHashes(print.hashes);
  const maybe = rows
    .map((row) => ({
      row,
      ...closest(
        versions,
        (row.hashes ?? []).map(fromHex).filter((h): h is Uint8Array => h !== null),
      ),
    }))
    .filter((m) => m.distance <= MAYBE_DISTANCE)
    .sort((a, b) => a.distance - b.distance);

  const unsure: typeof maybe = [];
  for (const m of maybe) {
    if (m.distance <= SURE_DISTANCE) add(m.row, m.distance);
    else unsure.push(m);
  }
  // Already matched for certain: no need to download more photos.
  if (matches.size === 0 && unsure.length > 0) {
    const own = await pictureOf(url, pictures);
    for (const m of unsure.slice(0, MAX_CONFIRM)) {
      if (!own) break;
      const other = await pictureOf(m.row.url, pictures);
      if (other && overlapScore(own, other, m.turn) >= SAME_PICTURE) {
        add(m.row, m.distance);
        break;
      }
    }
  }
  return [...matches.values()];
}

/**
 * Raises a flag for every photo near-identical to one on a DIFFERENT property
 * and returns the number of open flags on this listing (new and earlier ones;
 * flags the system admin dismissed stay dismissed). Throws on database errors.
 */
export async function flagDuplicatePhotos(
  target: FingerprintTarget,
  hashes: Map<string, Fingerprint>,
): Promise<{ newFlags: number; openFlags: number; openPhotos: number }> {
  let newFlags = 0;
  if (hashes.size > 0) {
    const pictures = new Map<string, Promise<Uint8Array | null>>();
    const found = await inBatches([...hashes], FETCH_CONCURRENCY, ([url, print]) =>
      findCopies(url, print, target.propertyId, pictures),
    );
    const writes: Parameters<typeof ListingFlag.bulkWrite>[0] = found.flat().map((m) => ({
      updateOne: {
        filter: {
          listingId: target.listingId,
          matchedListingId: m.other.listingId,
          url: m.url,
        },
        update: {
          $setOnInsert: {
            kind: "duplicate_photo",
            propertyId: target.propertyId,
            matchedPropertyId: m.other.propertyId,
            matchedUrl: m.other.url,
            distance: Math.round(m.distance / 4),
            status: "open",
          },
        },
        upsert: true,
      },
    }));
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

/**
 * Brings photos checked by an older version up to date, a few at a time (daily
 * job), so new photos are compared with them too.
 */
export async function upgradeFingerprints(
  budgetMs = 15_000,
  batch = 40,
): Promise<{ done: number }> {
  const until = Date.now() + budgetMs;
  let done = 0;
  while (Date.now() < until) {
    const rows = (await MediaFingerprint.find({ version: { $in: [null, 1] } })
      .select("url")
      .limit(batch)
      .lean()) as { _id: unknown; url: string }[];
    if (rows.length === 0) break;
    await inBatches(rows, FETCH_CONCURRENCY, async (row) => {
      const print = await fingerprintWithRetry(row.url);
      await MediaFingerprint.updateOne(
        { _id: row._id },
        // A photo that is gone is marked as done, so it is not tried every day.
        { $set: print ? toRow(print) : { version: FINGERPRINT_VERSION, unreadable: true } },
      );
      done += 1;
    });
  }
  return { done };
}
