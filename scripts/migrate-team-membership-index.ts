import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Agents on several owners' teams (client decision 2026-12-10).
 *
 * `teammemberships` had a partial unique index `{ memberUserId: 1 }` (status
 * "active"): one active team place per person. Agents may now hold one per
 * owner, so the model declares `ownerId_1_memberUserId_1_active` instead
 * (`{ ownerId: 1, memberUserId: 1 }`, unique, status "active") and the old
 * index must go. Everyone but agents is still kept to one team in
 * `lib/team-membership`.
 *
 * Until this runs, a second team request to an agent is refused with the usual
 * "already on another owner's team" answer; nothing else changes.
 *
 * Rules (as in the other index scripts): raw collection calls only, never
 * `syncIndexes()` or `createIndexes()` on the model.
 */

const COLLECTION = "teammemberships";
const OLD_KEY = { memberUserId: 1 };
const NEW_NAME = "ownerId_1_memberUserId_1_active";
const NEW_KEY = { ownerId: 1, memberUserId: 1 };
const NEW_OPTIONS = {
  unique: true,
  name: NEW_NAME,
  partialFilterExpression: { status: "active" },
};

const USAGE = `Usage: npm run migrate:team-membership-index [-- --apply]

  (no flags)   dry-run: report the indexes and what would change
  --apply      create ${NEW_NAME} (if missing), then drop the one-per-person index
  --help       show this help`;

interface IndexInfo {
  name?: string;
  key: Record<string, unknown>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
}

function describeTarget(uri: string): string {
  try {
    const url = new URL(uri);
    return `${url.host}/${url.pathname.replace(/^\//, "") || "(default)"}`;
  } catch {
    return "(unparseable URI — target hidden)";
  }
}

function sameKey(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isOldIndex(index: IndexInfo): boolean {
  return (
    sameKey(index.key, OLD_KEY) &&
    index.unique === true &&
    JSON.stringify(index.partialFilterExpression ?? null) === JSON.stringify({ status: "active" })
  );
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.some((arg) => !["--apply", "--help"].includes(arg))) {
    console.error(USAGE);
    return 1;
  }
  if (args.includes("--help")) {
    console.log(USAGE);
    return 0;
  }
  const apply = args.includes("--apply");
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Missing MONGODB_URI.");
  console.log(`[team-index] Target: ${describeTarget(uri)}${apply ? "" : " (dry run)"}`);

  await mongoose.connect(uri, { bufferCommands: false, connectTimeoutMS: 10000 });
  const db = mongoose.connection.db;
  if (!db) throw new Error("No database handle after connect.");
  const collection = db.collection(COLLECTION);

  const read = async (): Promise<IndexInfo[]> => {
    try {
      return (await collection.indexes()) as unknown as IndexInfo[];
    } catch (error) {
      if ((error as { code?: number }).code === 26) return [];
      throw error;
    }
  };

  const before = await read();
  for (const index of before) console.log(`  ${index.name}: ${JSON.stringify(index.key)}`);
  const hasNew = before.some((index) => index.name === NEW_NAME);
  const old = before.filter(isOldIndex);

  // Two active places for one owner and person would block the new index.
  const clashes = await collection
    .aggregate([
      { $match: { status: "active" } },
      { $group: { _id: { o: "$ownerId", m: "$memberUserId" }, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
      { $count: "n" },
    ])
    .toArray();
  if ((clashes[0]?.n ?? 0) > 0) {
    console.error(`[team-index] ${clashes[0]?.n} owner/person pairs have two active places. Stop.`);
    return 1;
  }

  if (!apply) {
    console.log(`[team-index] would ${hasNew ? "keep" : "create"} ${NEW_NAME}`);
    console.log(`[team-index] would drop: ${old.map((i) => i.name).join(", ") || "nothing"}`);
    return 0;
  }

  if (!hasNew) {
    await collection.createIndex(NEW_KEY, NEW_OPTIONS);
    console.log(`[team-index] created ${NEW_NAME}`);
  }
  for (const index of old) {
    if (index.name) {
      await collection.dropIndex(index.name);
      console.log(`[team-index] dropped ${index.name}`);
    }
  }
  const after = await read();
  if (!after.some((index) => index.name === NEW_NAME) || after.some(isOldIndex)) {
    console.error("[team-index] indexes are not as expected after the change.");
    return 1;
  }
  console.log("[team-index] done.");
  return 0;
}

main()
  .then(async (code) => {
    await mongoose.disconnect();
    process.exit(code);
  })
  .catch(async (error: unknown) => {
    console.error(
      `[team-index] failed: ${String((error as Error)?.message ?? error).replace(/mongodb(\+srv)?:\/\/\S+/gi, "[redacted]")}`,
    );
    await mongoose.disconnect().catch(() => undefined);
    process.exit(1);
  });
