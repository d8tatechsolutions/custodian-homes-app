import { TeamMembership } from "@/models/TeamMembership";

/**
 * Old and new deployments side by side (2026-12-11).
 *
 * Before agents could be on several teams (decision 2026-12-10), `teammemberships`
 * had a unique index allowing one active place per person (`memberUserId_1`).
 * Older deployments still declare it, and Mongoose recreates it when one of them
 * starts. This release only needs one active place per owner AND person
 * (`ownerId_1_memberUserId_1_active`), so the app repairs the indexes itself:
 * before an agent takes a second place, and again if the old index refuses one.
 * Old code is unaffected: it never puts anyone on a second team.
 */

const OLD_KEY = JSON.stringify({ memberUserId: 1 });
const NEW_NAME = "ownerId_1_memberUserId_1_active";
const NEW_KEY = { ownerId: 1, memberUserId: 1 } as const;
const ACTIVE = JSON.stringify({ status: "active" });
/** Old deployments may recreate the index at any time; look again after this long. */
const RECHECK_MS = 5 * 60_000;

interface IndexInfo {
  name?: string;
  key: Record<string, unknown>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
}

export function isOneTeamPerPersonIndex(index: IndexInfo): boolean {
  return (
    JSON.stringify(index.key) === OLD_KEY &&
    index.unique === true &&
    JSON.stringify(index.partialFilterExpression ?? null) === ACTIVE
  );
}

/** A duplicate-key error raised by the old one-team-per-person index. */
export function isOneTeamIndexError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: number; keyPattern?: Record<string, unknown>; message?: string };
  if (e.code !== 11000) return false;
  if (e.keyPattern) return JSON.stringify(e.keyPattern) === OLD_KEY;
  return /index: memberUserId_1 /.test(e.message ?? "");
}

let checkedAt = 0;
let running: Promise<boolean> | null = null;

/**
 * Makes sure several team places can exist: creates the per-owner index when
 * missing and drops the one-per-person index. Returns true when something was
 * changed. Never throws: a failure is logged and the caller carries on (the
 * old index then refuses the place, and the person sees the usual message).
 */
export async function allowSeveralTeamPlaces(options: { force?: boolean } = {}): Promise<boolean> {
  if (!options.force && Date.now() - checkedAt < RECHECK_MS) return false;
  running ??= (async () => {
    try {
      const collection = TeamMembership.collection;
      const indexes = (await collection.indexes()) as unknown as IndexInfo[];
      let changed = false;
      if (!indexes.some((index) => index.name === NEW_NAME)) {
        await collection.createIndex(NEW_KEY, {
          unique: true,
          name: NEW_NAME,
          partialFilterExpression: { status: "active" },
        });
        changed = true;
      }
      for (const index of indexes.filter(isOneTeamPerPersonIndex)) {
        if (!index.name) continue;
        await collection.dropIndex(index.name).catch((error: { codeName?: string }) => {
          // Another instance dropped it first.
          if (error?.codeName !== "IndexNotFound") throw error;
        });
        changed = true;
      }
      checkedAt = Date.now();
      if (changed) console.info("[team-index] repaired: several team places allowed");
      return changed;
    } catch (error) {
      console.error("[team-index] could not repair the team indexes", error);
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Test hook: forget when the indexes were last checked. */
export function resetTeamIndexCheck(): void {
  checkedAt = 0;
  running = null;
}
