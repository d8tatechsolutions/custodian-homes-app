/**
 * Turns a caught error into text that is safe to send to the browser.
 *
 * The app's own business rules throw a plain `new Error("…")` (or one of the
 * listed domain error classes) with a message written for the user, such as
 * "Commission accrual not found". Those pass through unchanged.
 *
 * Anything else — Mongoose and MongoDB errors (validation, cast, duplicate
 * key, bulk write), network and file-system errors (they carry `code`,
 * `errno` or `syscall`), type errors from a bug — can name collections,
 * indexes, fields, hosts or code paths. Those are logged on the server and
 * replaced by `fallback`.
 */
type ErrorClass = abstract new (...args: never[]) => Error;

const MAX_PUBLIC_MESSAGE = 300;

export function publicErrorMessage(
  error: unknown,
  fallback: string,
  allowed: readonly ErrorClass[] = [],
): string {
  if (isPublicError(error, allowed)) return error.message;
  console.error("[api] internal error replaced by a generic message:", fallback, error);
  return fallback;
}

/**
 * Text that only an internal error would carry, checked even on the app's own
 * plain errors (a configuration check such as "JWT_SECRET is not set" is a
 * plain Error too): environment variable names, database and network codes,
 * file paths and stack lines, links, and the wording of code faults.
 */
const INTERNAL_DETAIL = [
  /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/, // FIELD_ENCRYPTION_KEY, MONGODB_URI, …
  /mongo|E11000|duplicate key|bson|ObjectId|Cast to /i,
  /\bE(?:CONNREFUSED|CONNRESET|NOTFOUND|TIMEDOUT|AUTH|PIPE|ACCES|NOENT|HOSTUNREACH|ADDRINUSE)\b/,
  /\benvironment variable|\bprocess\.env\b/i,
  /node_modules|\.(?:[cm]?[jt]sx?)\b|\bat .+:\d+:\d+/, // file paths and stack lines
  /[a-z][a-z0-9+.-]*:\/\//i, // links and connection strings
  /is not a function|Cannot read propert|is not defined|undefined|\bNaN\b|Unexpected token/i,
];

function isPublicError(error: unknown, allowed: readonly ErrorClass[]): error is Error {
  if (!(error instanceof Error)) return false;
  const plain = Object.getPrototypeOf(error) === Error.prototype;
  if (!plain && !allowed.some((cls) => error instanceof cls)) return false;
  if ("code" in error || "errno" in error || "syscall" in error) return false;
  const message = error.message.trim();
  if (message.length === 0 || message.length > MAX_PUBLIC_MESSAGE) return false;
  return !looksInternal(message);
}

/** True when a message reads like an internal detail (see `INTERNAL_DETAIL`). */
export function looksInternal(message: string): boolean {
  return INTERNAL_DETAIL.some((pattern) => pattern.test(message));
}

/**
 * Screens: whether a caught error's message may be shown as it is. The app's own
 * errors (the server's checked answer, or a message a screen wrote) pass; the
 * browser's own faults ("Failed to fetch", "Unexpected token '<'…", a code bug)
 * and anything that looks internal don't, so the screen shows its own words.
 * Use it in place of `error instanceof Error`.
 */
export function isUserFacingError(error: unknown): error is Error {
  if (!(error instanceof Error)) return false;
  if (
    error instanceof TypeError ||
    error instanceof SyntaxError ||
    error instanceof RangeError ||
    error instanceof ReferenceError ||
    error instanceof EvalError ||
    error instanceof URIError ||
    error.name === "AbortError" ||
    (typeof DOMException !== "undefined" && error instanceof DOMException)
  ) {
    return false;
  }
  const message = error.message.trim();
  return message.length > 0 && message.length <= MAX_PUBLIC_MESSAGE && !looksInternal(message);
}
