/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { activeAssignment } from "@/test/utils/assignment-mocks";
import {
  makeInvoice,
  makeLease,
  makeObjectId,
  makeProperty,
  makeUnit,
  makeUser,
  type TestUser,
} from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));

import { GET } from "@/app/api/v1/amounts/route";

const { user, property, unit, invoice, lease, managementAssignment } = getModelStubs();

const SELF_ID = makeObjectId("self");
const OWNER_ID = makeObjectId("admin");
const OTHER_OWNER_ID = makeObjectId("otherowner");
const PROP_ID = makeObjectId("prop1");
const BLOCK_ID = makeObjectId("block1");
const FLOOR_ID = makeObjectId("floor1");
const UNIT_ID = makeObjectId("unit-assigned");

/** A property carrying a floor-level and block-level rent override. */
function propertyWithHierarchy(overrides: Record<string, unknown> = {}) {
  return {
    ...makeProperty({ _id: PROP_ID, ownerId: OWNER_ID }),
    blocks: [
      {
        _id: BLOCK_ID,
        name: "A",
        rentOverride: 20000,
        floors: [{ _id: FLOOR_ID, level: 1, label: "1", unitsPerFloor: 1, rentOverride: 25000 }],
      },
    ],
    ...overrides,
  };
}

function stubReads({
  docs = [] as unknown[],
  units = [] as unknown[],
  invoices = [] as unknown[],
  leases = [] as unknown[],
  invoiceCount = 0,
  periodHistory = [] as unknown[],
} = {}) {
  property.find.mockReturnValue(buildQuery(docs));
  unit.find.mockReturnValue(buildQuery(units));
  invoice.find.mockReturnValue(buildQuery(invoices));
  lease.find.mockReturnValue(buildQuery(leases));
  invoice.countDocuments.mockResolvedValue(invoiceCount);
  invoice.aggregate.mockResolvedValue(periodHistory);
}

function signIn(role: TestUser["role"], overrides: Partial<TestUser> = {}) {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: SELF_ID, role, ...overrides })));
  if (role === "admin") {
    managementAssignment.find.mockReturnValue(
      buildQuery([
        activeAssignment({
          principalUserId: SELF_ID,
          accessRole: "admin",
          propertyId: PROP_ID,
          permissions: ["invoice:read"],
        }),
      ]),
    );
  }
  return signToken(SELF_ID);
}

async function json(res: Response) {
  return (await res.json()) as Record<string, number | string>;
}

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

describe("GET /api/v1/amounts", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("returns 401 when unauthenticated", async () => {
    const res = await GET(buildRequest("/api/v1/amounts"));
    expect(res.status).toBe(401);
  });

  it("returns 403 for a tenant", async () => {
    const token = signIn("tenant");
    const res = await GET(buildRequest("/api/v1/amounts", { token }));
    expect(res.status).toBe(403);
  });

  it("returns the documented response shape", async () => {
    const token = signIn("admin");
    stubReads();

    const body = await json(await GET(buildRequest("/api/v1/amounts", { token })));

    expect(Object.keys(body).sort()).toEqual(
      [
        "byPeriod",
        "contractedRent",
        "currencies",
        "currency",
        "invoiceCount",
        "occupiedMonthlyRent",
        "occupiedUnitCount",
        "openInvoiceCount",
        "period",
        "potentialMonthlyRent",
        "rentBilled",
        "rentCollected",
        "rentOutstanding",
        "unitCount",
      ].sort(),
    );
    expect(body.period).toMatch(PERIOD_RE);
  });

  it("forces an owner onto their own portfolio even when ownerId is supplied", async () => {
    const token = signIn("admin");
    stubReads({
      docs: [propertyWithHierarchy()],
      units: [
        makeUnit({
          propertyId: PROP_ID,
          ownerId: SELF_ID,
          floorId: FLOOR_ID,
          blockId: BLOCK_ID,
          rent: 30000,
          status: "occupied",
        }),
        makeUnit({
          propertyId: PROP_ID,
          ownerId: SELF_ID,
          floorId: FLOOR_ID,
          blockId: BLOCK_ID,
          rent: null,
          status: "occupied",
        }),
      ],
      invoices: [
        makeInvoice({ ownerId: SELF_ID, amountDue: 55000, amountPaid: 20000 }),
        makeInvoice({ ownerId: SELF_ID, amountDue: 1000, amountPaid: 0, status: "paid" }),
      ],
      invoiceCount: 2,
      leases: [
        makeLease({ ownerId: SELF_ID, rentAmount: 50000, startDate: new Date("2026-10-01") }),
      ],
    });

    const res = await GET(
      buildRequest("/api/v1/amounts", { token, query: { ownerId: OTHER_OWNER_ID } }),
    );

    expect(res.status).toBe(200);
    // Scope is derived from the session, never the query string.
    expect(unit.find).toHaveBeenCalledWith({ propertyId: { $in: [PROP_ID] } });
    expect(invoice.find).toHaveBeenCalledWith({
      propertyId: { $in: [PROP_ID] },
      period: expect.any(String),
      status: { $nin: ["draft", "void"] },
    });

    const body = await json(res);
    // 30000 (own rent) + 25000 (floor override) — not the block's 20000.
    expect(body.potentialMonthlyRent).toBe(55000);
    expect(body.occupiedMonthlyRent).toBe(55000);
    expect(body.contractedRent).toBe(50000);
    expect(body.rentBilled).toBe(56000);
    expect(body.rentCollected).toBe(20000);
    expect(body.rentOutstanding).toBe(36000);
    expect(body.openInvoiceCount).toBe(2);
    expect(body.unitCount).toBe(2);
    expect(body.occupiedUnitCount).toBe(2);
    expect(body.invoiceCount).toBe(2);
  });

  it("summarises per-period history scoped to the caller, excluding drafts and voids", async () => {
    const token = signIn("admin");
    stubReads({
      periodHistory: [
        {
          _id: { period: "2026-09", currency: "KES" },
          billed: 50000,
          collected: 20000,
          open: 1,
          count: 2,
        },
        {
          _id: { period: "2026-08", currency: "KES" },
          billed: 30000,
          collected: 30000,
          open: 0,
          count: 2,
        },
        {
          _id: { period: "2026-08", currency: "USD" },
          billed: 400,
          collected: 100,
          open: 1,
          count: 1,
        },
      ],
    });

    const body = (await json(await GET(buildRequest("/api/v1/amounts", { token })))) as Record<
      string,
      unknown
    >;

    expect(body.byPeriod).toEqual([
      {
        period: "2026-09",
        billed: 50000,
        collected: 20000,
        open: 1,
        count: 2,
        totals: { KES: { billed: 50000, collected: 20000 } },
      },
      {
        period: "2026-08",
        billed: 30000,
        collected: 30000,
        open: 1,
        count: 3,
        // Dollars are kept apart, never added to the shillings.
        totals: { KES: { billed: 30000, collected: 30000 }, USD: { billed: 400, collected: 100 } },
      },
    ]);
    expect(invoice.aggregate).toHaveBeenCalledWith(
      expect.arrayContaining([
        { $match: { propertyId: { $in: [PROP_ID] }, status: { $nin: ["draft", "void"] } } },
      ]),
    );
  });

  it("resolves a unit with no rent through the block override", async () => {
    const token = signIn("admin");
    stubReads({
      docs: [
        propertyWithHierarchy({
          blocks: [
            { _id: BLOCK_ID, rentOverride: 20000, floors: [{ _id: FLOOR_ID, rentOverride: null }] },
          ],
        }),
      ],
      units: [makeUnit({ propertyId: PROP_ID, floorId: FLOOR_ID, blockId: BLOCK_ID, rent: null })],
    });

    const body = await json(await GET(buildRequest("/api/v1/amounts", { token })));
    expect(body.potentialMonthlyRent).toBe(20000);
  });

  it.each(["caretaker", "custodian"] as const)(
    "scopes %s rollups to assignments instead of the managing owner",
    async (role) => {
      const token = signIn(role, role === "caretaker" ? { privileges: ["manage_invoices"] } : {});
      managementAssignment.find.mockReturnValue(
        buildQuery([
          activeAssignment({
            principalUserId: SELF_ID,
            accessRole: role,
            propertyId: PROP_ID,
            permissions: ["invoice:read"],
          }),
        ]),
      );
      stubReads({
        docs: [propertyWithHierarchy()],
        units: [makeUnit({ propertyId: PROP_ID, ownerId: OWNER_ID, rent: 15000 })],
      });

      // `ownerId` from the query string is ignored for staff.
      const res = await GET(
        buildRequest("/api/v1/amounts", { token, query: { ownerId: OTHER_OWNER_ID } }),
      );

      expect(res.status).toBe(200);
      expect(property.find).toHaveBeenCalledWith({ _id: { $in: [PROP_ID] } });
      expect(unit.find).toHaveBeenCalledWith({ propertyId: { $in: [PROP_ID] } });
      const invoiceFilter = invoice.find.mock.lastCall?.[0] as Record<string, unknown>;
      expect(invoiceFilter).toEqual({
        propertyId: { $in: [PROP_ID] },
        period: expect.any(String),
        status: { $nin: ["draft", "void"] },
      });
      expect(invoiceFilter).not.toHaveProperty("ownerId");

      const body = await json(res);
      expect(body.potentialMonthlyRent).toBe(15000);
    },
  );

  it("scopes a unit-assigned caretaker to that unit, not its parent property", async () => {
    const token = signIn("caretaker", { privileges: ["manage_invoices"] });
    managementAssignment.find.mockReturnValue(
      buildQuery([
        activeAssignment({
          principalUserId: SELF_ID,
          accessRole: "caretaker",
          propertyId: PROP_ID,
          unitId: UNIT_ID,
          scopeType: "unit",
          permissions: ["invoice:read"],
        }),
      ]),
    );
    // The unit stub answers both the scope resolution and the rollup query.
    stubReads({
      docs: [propertyWithHierarchy()],
      units: [makeUnit({ _id: UNIT_ID, propertyId: PROP_ID, ownerId: OWNER_ID, rent: 12000 })],
      leases: [],
    });

    const res = await GET(buildRequest("/api/v1/amounts", { token }));

    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({ _id: { $in: [UNIT_ID] } });
    expect(invoice.find).toHaveBeenCalledWith(
      expect.objectContaining({ unitId: { $in: [UNIT_ID] } }),
    );

    const body = await json(res);
    expect(body.potentialMonthlyRent).toBe(12000);
  });

  it("returns zeroed amounts for staff whose assignments resolve no scope", async () => {
    const token = signIn("custodian");
    // A block-scoped assignment whose block holds no units resolves to no
    // property, unit or tenant clause.
    managementAssignment.find.mockReturnValue(
      buildQuery([
        activeAssignment({
          principalUserId: SELF_ID,
          accessRole: "custodian",
          propertyId: PROP_ID,
          scopeType: "block",
          permissions: ["invoice:read"],
        }),
      ]),
    );
    stubReads();

    const res = await GET(buildRequest("/api/v1/amounts", { token }));

    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body).toMatchObject({
      potentialMonthlyRent: 0,
      occupiedMonthlyRent: 0,
      contractedRent: 0,
      rentBilled: 0,
      rentCollected: 0,
      rentOutstanding: 0,
      openInvoiceCount: 0,
      unitCount: 0,
      invoiceCount: 0,
      occupiedUnitCount: 0,
    });
    expect(body.byPeriod).toEqual([]);
    // Fail closed: no rollup query may run against a blank scope.
    expect(invoice.find).not.toHaveBeenCalled();
    expect(invoice.countDocuments).not.toHaveBeenCalled();
    expect(invoice.aggregate).not.toHaveBeenCalled();
    expect(lease.find).not.toHaveBeenCalled();
  });

  it("scopes an admin to assigned properties without requiring ownerScope", async () => {
    const token = signIn("admin");
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: SELF_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROP_ID,
          permissions: ["invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    stubReads({
      docs: [propertyWithHierarchy()],
      units: [makeUnit({ propertyId: PROP_ID, rent: 20000 })],
    });

    const res = await GET(buildRequest("/api/v1/amounts", { token }));

    expect(res.status).toBe(200);
    expect(unit.find).toHaveBeenCalledWith({ propertyId: { $in: [PROP_ID] } });
    expect(invoice.find).toHaveBeenCalledWith(
      expect.objectContaining({ propertyId: { $in: [PROP_ID] } }),
    );
    const body = await json(res);
    expect(body.potentialMonthlyRent).toBe(20000);
  });

  it("returns 403 for a caretaker asking about a property outside their assignment", async () => {
    const token = signIn("caretaker", {
      privileges: ["manage_invoices"],
    });
    managementAssignment.find.mockReturnValue(
      buildQuery([
        activeAssignment({
          principalUserId: SELF_ID,
          accessRole: "caretaker",
          propertyId: PROP_ID,
          permissions: ["invoice:read"],
        }),
      ]),
    );
    stubReads({ docs: [propertyWithHierarchy()] });

    const res = await GET(
      buildRequest("/api/v1/amounts", {
        token,
        query: { propertyId: makeObjectId("foreign") },
      }),
    );

    expect(res.status).toBe(403);
  });

  it("lets a system-admin scope to an explicit ownerId", async () => {
    const token = signIn("system-admin");
    stubReads({
      docs: [propertyWithHierarchy()],
      units: [makeUnit({ ownerId: OWNER_ID, rent: 40000 })],
    });

    await GET(buildRequest("/api/v1/amounts", { token, query: { ownerId: OWNER_ID } }));

    expect(property.find).toHaveBeenCalledWith({ ownerId: OWNER_ID });
    expect(unit.find).toHaveBeenCalledWith({ ownerId: OWNER_ID });
    expect(invoice.find).toHaveBeenCalledWith({
      ownerId: OWNER_ID,
      period: expect.any(String),
      status: { $nin: ["draft", "void"] },
    });
  });

  it("reads platform-wide for a system-admin with no ownerId", async () => {
    const token = signIn("system-admin");
    stubReads({
      units: [makeUnit({ rent: 40000 })],
      invoices: [makeInvoice({ amountDue: 40000 })],
      invoiceCount: 1,
    });

    const body = await json(await GET(buildRequest("/api/v1/amounts", { token })));

    expect(property.find).toHaveBeenCalledWith({});
    expect(unit.find).toHaveBeenCalledWith({});
    expect(body.rentOutstanding).toBe(40000);
  });

  it("honours an explicit period and rejects a malformed one", async () => {
    const token = signIn("admin");
    stubReads();

    await GET(buildRequest("/api/v1/amounts", { token, query: { period: "2026-05" } }));
    expect(invoice.find).toHaveBeenCalledWith({
      propertyId: { $in: [PROP_ID] },
      period: "2026-05",
      status: { $nin: ["draft", "void"] },
    });

    resetModelStubs();
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: SELF_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        activeAssignment({
          principalUserId: SELF_ID,
          accessRole: "admin",
          propertyId: PROP_ID,
          permissions: ["invoice:read"],
        }),
      ]),
    );
    stubReads();
    const res = await GET(
      buildRequest("/api/v1/amounts", { token, query: { period: "not-a-period" } }),
    );
    expect((await json(res)).period).toMatch(PERIOD_RE);
  });

  it("returns zeros for an empty portfolio", async () => {
    const token = signIn("admin");
    stubReads();

    const body = await json(await GET(buildRequest("/api/v1/amounts", { token })));

    expect(body).toMatchObject({
      potentialMonthlyRent: 0,
      occupiedMonthlyRent: 0,
      contractedRent: 0,
      rentBilled: 0,
      rentCollected: 0,
      rentOutstanding: 0,
      openInvoiceCount: 0,
      unitCount: 0,
      invoiceCount: 0,
      occupiedUnitCount: 0,
    });
    expect(body.byPeriod).toEqual([]);
  });
});
