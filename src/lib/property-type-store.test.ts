/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/PropertyType", () => ({ PropertyTypeModel: getModelStubs().propertytype }));

import {
  createPropertyType,
  invalidatePropertyTypeCache,
  listPropertyTypes,
} from "@/lib/property-type-store";
import { SEED_PROPERTY_TYPES } from "@/lib/property-types";

const { propertytype } = getModelStubs();

describe("built-in property types (client decision 2026-12-12)", () => {
  beforeEach(() => {
    resetModelStubs();
    invalidatePropertyTypeCache();
  });

  it("adds missing built-ins once, insert-only, so admin changes are kept", async () => {
    propertytype.bulkWrite.mockResolvedValue({});
    propertytype.find.mockReturnValue(
      buildQuery([
        { _id: "1", key: "apartment", label: "Flats", order: 0, active: true },
        { _id: "2", key: "villa", label: "Villa", order: 1, active: false },
        { _id: "3", key: "houseboat", label: "Houseboat", order: 20, active: true, setup: "house" },
      ]),
    );

    const types = await listPropertyTypes({ includeInactive: true });
    expect(propertytype.bulkWrite).toHaveBeenCalledTimes(1);
    const ops = propertytype.bulkWrite.mock.calls[0][0] as {
      updateOne: {
        filter: Record<string, unknown>;
        update: Record<string, unknown>;
        upsert: boolean;
      };
    }[];
    expect(ops).toHaveLength(SEED_PROPERTY_TYPES.length);
    for (const op of ops) {
      // Only the key: a deleted built-in also matches, so it is not brought back.
      expect(Object.keys(op.updateOne.filter)).toEqual(["key"]);
      expect(Object.keys(op.updateOne.update)).toEqual(["$setOnInsert"]);
      expect(op.updateOne.upsert).toBe(true);
    }

    // The admin's renames and switches stand; setups resolve per type.
    expect(types.map((t) => [t.key, t.label, t.active, t.setup])).toEqual([
      ["apartment", "Flats", true, "building"],
      ["villa", "Villa", false, "house"],
      ["houseboat", "Houseboat", true, "house"],
    ]);

    invalidatePropertyTypeCache();
    await listPropertyTypes();
    expect(propertytype.bulkWrite).toHaveBeenCalledTimes(1);
  });

  it("a new type keeps the setup the system admin chose (floors by default)", async () => {
    propertytype.findOne.mockReturnValueOnce(buildQuery(null));
    propertytype.findOne.mockReturnValueOnce(buildQuery(null));
    propertytype.create.mockImplementation(async (doc: Record<string, unknown>) => ({
      _id: "9",
      ...doc,
    }));
    const created = await createPropertyType({ label: "Cottage", setup: "house" });
    expect(created).toMatchObject({ key: "cottage", setup: "house" });
    expect(propertytype.create).toHaveBeenCalledWith(expect.objectContaining({ setup: "house" }));

    propertytype.findOne.mockReturnValueOnce(buildQuery(null));
    propertytype.findOne.mockReturnValueOnce(buildQuery(null));
    const plain = await createPropertyType({ label: "Chalet" });
    expect(plain.setup).toBe("building");
  });
});
