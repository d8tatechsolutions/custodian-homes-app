/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

// authenticateSession takes the role from the account; here the token carries it.
vi.mock("@/lib/auth-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth-scope")>();
  const { authenticate } = await import("@/lib/permissions");
  return { ...actual, authenticateSession: async (request: Request) => authenticate(request) };
});
vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/PropertyFavorite", () => ({
  PropertyFavorite: getModelStubs().propertyFavorite,
}));
vi.mock("@/models/UnitFavorite", () => ({ UnitFavorite: getModelStubs().unitFavorite }));

import { POST } from "@/app/api/v1/favourites/merge/route";

const { property, unit, propertyFavorite, unitFavorite } = getModelStubs();
const TENANT = makeObjectId("merge-tenant");
const HOME = makeObjectId("merge-home");
const HIDDEN = makeObjectId("merge-hidden");
const UNIT = makeObjectId("merge-unit");
const UNIT_HOME = makeObjectId("merge-unit-home");

const merge = (body: unknown, token?: string) =>
  POST(buildRequest("/api/v1/favourites/merge", { method: "POST", body, token }));

describe("POST /api/v1/favourites/merge", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("401 when signed out", async () => {
    const res = await merge({ propertyIds: [HOME] });
    expect(res.status).toBe(401);
  });

  it.each(["admin", "caretaker", "custodian", "broker", "system-admin"])(
    "403 for a %s (only tenants take device saves)",
    async (role) => {
      const res = await merge({ propertyIds: [HOME] }, signToken(TENANT, { role }));
      expect(res.status).toBe(403);
      expect(propertyFavorite.bulkWrite).not.toHaveBeenCalled();
    },
  );

  it("adds only public homes, never removes, and keeps existing saves as they are", async () => {
    property.find.mockReturnValueOnce(buildQuery([{ _id: HOME }]));
    propertyFavorite.bulkWrite.mockResolvedValue({ upsertedCount: 1 });

    const res = await merge(
      { propertyIds: [HOME, HIDDEN, HOME] },
      signToken(TENANT, { role: "tenant" }),
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(property.find).toHaveBeenCalledWith({
      _id: { $in: [HOME, HIDDEN] },
      published: true,
      status: "available",
      deletedAt: null,
    });
    expect(propertyFavorite.bulkWrite).toHaveBeenCalledWith(
      [
        {
          updateOne: {
            filter: { userId: TENANT, propertyId: HOME },
            update: { $setOnInsert: { userId: TENANT, propertyId: HOME } },
            upsert: true,
          },
        },
      ],
      { ordered: false },
    );
    expect(propertyFavorite.deleteOne).not.toHaveBeenCalled();
    expect(propertyFavorite.deleteMany).not.toHaveBeenCalled();
    expect(body.data).toEqual({ addedProperties: 1, addedUnits: 0 });
  });

  it("adds units only when their home is published", async () => {
    unit.find.mockReturnValueOnce(
      buildQuery([
        { _id: UNIT, propertyId: UNIT_HOME },
        { _id: makeObjectId("other-unit"), propertyId: makeObjectId("unpublished") },
      ]),
    );
    property.find.mockReturnValueOnce(buildQuery([{ _id: UNIT_HOME }]));
    unitFavorite.bulkWrite.mockResolvedValue({ upsertedCount: 1 });

    const res = await merge(
      { unitIds: [UNIT, makeObjectId("other-unit")] },
      signToken(TENANT, { role: "tenant" }),
    );

    expect(res.status).toBe(200);
    const ops = unitFavorite.bulkWrite.mock.calls[0][0];
    expect(ops).toHaveLength(1);
    expect(ops[0].updateOne.filter).toEqual({ userId: TENANT, unitId: UNIT });
    expect((await res.json()).data.addedUnits).toBe(1);
  });

  it("treats a duplicate from another tab as already saved", async () => {
    property.find.mockReturnValueOnce(buildQuery([{ _id: HOME }]));
    propertyFavorite.bulkWrite.mockRejectedValue(
      Object.assign(new Error("dup"), { code: 11000, result: { upsertedCount: 0 } }),
    );

    const res = await merge({ propertyIds: [HOME] }, signToken(TENANT, { role: "tenant" }));
    expect(res.status).toBe(200);
    expect((await res.json()).data.addedProperties).toBe(0);
  });

  it.each([
    ["operator objects", { propertyIds: [{ $ne: null }] }],
    ["invalid ids", { unitIds: ["nope"] }],
    ["more than 50 ids", { unitIds: Array.from({ length: 51 }, (_, i) => makeObjectId(`u${i}`)) }],
    ["another user's id field", { propertyIds: [], userId: makeObjectId("victim") }],
  ])("rejects %s", async (_label, body) => {
    const res = await merge(body, signToken(TENANT, { role: "tenant" }));
    expect(res.status).toBe(400);
    expect(propertyFavorite.bulkWrite).not.toHaveBeenCalled();
  });
});
