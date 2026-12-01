/**
 * Limits on the shape of a JSON request body, checked once in the proxy for
 * every API write, so no route depends on capping each of its text fields.
 * Generous: the longest real values (property descriptions, messages, notes)
 * are a few thousand characters, and the largest array is a property structure.
 */
export const BODY_LIMITS = {
  /** Characters in any one text value. */
  maxString: 20_000,
  /** Items in any one list. */
  maxArray: 2_000,
  /** Fields in any one object. */
  maxKeys: 500,
  /** Nesting depth of objects and lists. */
  maxDepth: 32,
} as const;

/** What is over the limit, or null when the body is within every limit. */
export function bodyLimitProblem(value: unknown, depth = 0): string | null {
  if (depth > BODY_LIMITS.maxDepth) return "nested too deeply";
  if (typeof value === "string") {
    return value.length > BODY_LIMITS.maxString ? "a text field is too long" : null;
  }
  if (Array.isArray(value)) {
    if (value.length > BODY_LIMITS.maxArray) return "a list is too long";
    for (const item of value) {
      const problem = bodyLimitProblem(item, depth + 1);
      if (problem) return problem;
    }
    return null;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > BODY_LIMITS.maxKeys) return "too many fields";
    for (const [key, item] of entries) {
      if (key.length > 200) return "a field name is too long";
      const problem = bodyLimitProblem(item, depth + 1);
      if (problem) return problem;
    }
  }
  return null;
}
