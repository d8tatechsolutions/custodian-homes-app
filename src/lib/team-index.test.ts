/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

const collection = vi.hoisted(() => ({
  indexes: vi.fn(),
  createIndex: vi.fn(),
  dropIndex: vi.fn(),
}));
vi.mock("@/models/TeamMembership", () => ({ TeamMembership: { collection } }));

import {
  allowSeveralTeamPlaces,
  isOneTeamIndexError,
  isOneTeamPerPersonIndex,
  resetTeamIndexCheck,
} from "@/lib/team-index";

const OLD = {
  name: "memberUserId_1",
  key: { memberUserId: 1 },
  unique: true,
  partialFilterExpression: { status: "active" },
};
const NEW = {
  name: "ownerId_1_memberUserId_1_active",
  key: { ownerId: 1, memberUserId: 1 },
  unique: true,
  partialFilterExpression: { status: "active" },
};

beforeEach(() => {
  resetTeamIndexCheck();
  collection.indexes.mockReset();
  collection.createIndex.mockReset().mockResolvedValue("ok");
  collection.dropIndex.mockReset().mockResolvedValue({});
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("team index repair (old and new deployments side by side)", () => {
  it("recognises only the old one-team-per-person index", () => {
    expect(isOneTeamPerPersonIndex(OLD)).toBe(true);
    expect(isOneTeamPerPersonIndex(NEW)).toBe(false);
    expect(isOneTeamPerPersonIndex({ ...OLD, unique: false })).toBe(false);
    expect(
      isOneTeamPerPersonIndex({
        key: { memberUserId: 1, status: 1, createdAt: -1 },
        name: "memberUserId_1_status_1_createdAt_-1",
      }),
    ).toBe(false);
  });

  it("recognises the old index's duplicate-key error", () => {
    expect(isOneTeamIndexError({ code: 11000, keyPattern: { memberUserId: 1 } })).toBe(true);
    expect(
      isOneTeamIndexError({
        code: 11000,
        message: "E11000 duplicate key error collection: x index: memberUserId_1 dup key",
      }),
    ).toBe(true);
    expect(isOneTeamIndexError({ code: 11000, keyPattern: { ownerId: 1, memberUserId: 1 } })).toBe(
      false,
    );
    expect(isOneTeamIndexError(new Error("x"))).toBe(false);
  });

  it("drops the old index and keeps the new one", async () => {
    collection.indexes.mockResolvedValue([OLD, NEW]);
    expect(await allowSeveralTeamPlaces()).toBe(true);
    expect(collection.dropIndex).toHaveBeenCalledWith("memberUserId_1");
    expect(collection.createIndex).not.toHaveBeenCalled();
  });

  it("creates the per-owner index when it is missing", async () => {
    collection.indexes.mockResolvedValue([OLD]);
    await allowSeveralTeamPlaces();
    expect(collection.createIndex).toHaveBeenCalledWith(
      { ownerId: 1, memberUserId: 1 },
      expect.objectContaining({ unique: true, name: NEW.name }),
    );
  });

  it("checks again only after a while, unless forced", async () => {
    collection.indexes.mockResolvedValue([NEW]);
    expect(await allowSeveralTeamPlaces()).toBe(false);
    await allowSeveralTeamPlaces();
    expect(collection.indexes).toHaveBeenCalledTimes(1);
    await allowSeveralTeamPlaces({ force: true });
    expect(collection.indexes).toHaveBeenCalledTimes(2);
  });

  it("never throws when the database refuses", async () => {
    collection.indexes.mockRejectedValue(new Error("not authorized"));
    expect(await allowSeveralTeamPlaces()).toBe(false);
  });

  it("tolerates another instance dropping it first", async () => {
    collection.indexes.mockResolvedValue([OLD, NEW]);
    collection.dropIndex.mockRejectedValue({ codeName: "IndexNotFound" });
    expect(await allowSeveralTeamPlaces()).toBe(true);
  });
});
