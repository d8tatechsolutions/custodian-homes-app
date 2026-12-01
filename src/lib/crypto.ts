import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Field-level encryption for at-rest PII (currently the national ID).
 *
 * Values are stored as `enc:v1:<base64(iv | authTag | ciphertext)>` using
 * AES-256-GCM with a random 96-bit IV per value. Encryption is
 * non-deterministic, which is fine because encrypted fields are never used in
 * queries or equality checks (they are not indexed).
 *
 * The format is versioned so the algorithm can change later without a flag
 * day. Values that do not carry the `enc:v1:` prefix are treated as legacy
 * plaintext and returned as-is on read, so existing rows keep working until a
 * backfill encrypts them.
 */

const PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

export function isEncrypted(value: string): boolean {
  return value.startsWith(PREFIX);
}

function getKey(): Buffer {
  const raw = process.env.FIELD_ENCRYPTION_KEY;
  if (raw) {
    const key = /^[0-9a-fA-F]{64}$/.test(raw)
      ? Buffer.from(raw, "hex")
      : Buffer.from(raw, "base64");
    if (key.length !== 32) {
      throw new Error("FIELD_ENCRYPTION_KEY must decode to 32 bytes (base64 or 64-char hex)");
    }
    return key;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("FIELD_ENCRYPTION_KEY is not set");
  }
  // Deterministic dev/test key so fixtures and local data stay stable. The seed
  // keeps the product's old name on purpose: changing it would make every value
  // already encrypted with it in a dev database unreadable.
  return createHash("sha256").update("keja-dev-field-encryption-key").digest();
}

/** Encrypts a value for storage. Empty strings and already-encrypted values pass through. */
export function encryptField(value: string): string {
  if (!value || isEncrypted(value)) return value;
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${Buffer.concat([iv, tag, ciphertext]).toString("base64")}`;
}

/** Decrypts a stored value. Legacy plaintext (no prefix) is returned unchanged. */
export function decryptField(value: string): string {
  if (!isEncrypted(value)) return value;
  const raw = Buffer.from(value.slice(PREFIX.length), "base64");
  if (raw.length < IV_LENGTH + TAG_LENGTH) {
    throw new Error("Malformed encrypted value");
  }
  const iv = raw.subarray(0, IV_LENGTH);
  const tag = raw.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = raw.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/**
 * Decrypts a stored value for display, returning `""` when the ciphertext
 * cannot be read (it was written under a different key, or is corrupt).
 *
 * Use this where an unreadable value must not break the whole response — e.g.
 * the session endpoint, where a throw would log the user out. The user then
 * sees an empty field and can re-enter it, which re-encrypts under the current
 * key. A missing or malformed key is a deploy error and still throws.
 */
export function decryptFieldOrEmpty(value: string): string {
  if (!isEncrypted(value)) return value;
  getKey();
  try {
    return decryptField(value);
  } catch {
    console.warn("[crypto] stored value could not be decrypted with the current key");
    return "";
  }
}
