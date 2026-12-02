/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken, withParams } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const service = vi.hoisted(() => {
  class VisitError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  }
  return {
    VisitError,
    bookVisit: vi.fn(),
    notifyVisitBooked: vi.fn(),
    notifyVisitCancelled: vi.fn(),
    reserveUnitForVisit: vi.fn(),
    canManageVisit: vi.fn(),
    staffPropertyIds: vi.fn(),
  };
});
const visitModel = vi.hoisted(() => ({ findById: vi.fn(), find: vi.fn(), updateOne: vi.fn() }));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/Visit", () => ({ Visit: visitModel }));
vi.mock("@/lib/visit-service", () => service);

import { PATCH } from "@/app/api/v1/visits/[id]/route";
import { POST } from "@/app/api/v1/visits/route";

const { user } = getModelStubs();
const TENANT_ID = makeObjectId("tenant");
const OWNER_ID = makeObjectId("admin");
const PROPERTY_ID = makeObjectId("prop");
const VISIT_ID = makeObjectId("visit");
const body = { propertyId: PROPERTY_ID, startsAt: "2026-12-07T07:00:00.000Z" };

function signedIn(role: "tenant" | "admin", id: string) {
  user.findById.mockReturnValue(buildQuery(makeUser({ _id: id, role })));
  return signToken(id);
}

const book = (token?: string, payload: unknown = body) =>
  POST(buildRequest("/api/v1/visits", { method: "POST", token, body: payload }));

beforeEach(() => {
  resetModelStubs();
  vi.clearAllMocks();
});

describe("POST /api/v1/visits", () => {
  it("asks visitors to sign in", async () => {
    expect((await book()).status).toBe(401);
    expect(service.bookVisit).not.toHaveBeenCalled();
  });

  it("is for tenant accounts only", async () => {
    const res = await book(signedIn("admin", OWNER_ID));
    expect(res.status).toBe(403);
    expect(service.bookVisit).not.toHaveBeenCalled();
  });

  it("rejects a bad property id or time before touching the database", async () => {
    const token = signedIn("tenant", TENANT_ID);
    expect((await book(token, { ...body, propertyId: { $ne: null } })).status).toBe(400);
    expect((await book(token, { ...body, startsAt: "tomorrow" })).status).toBe(400);
    expect(service.bookVisit).not.toHaveBeenCalled();
  });

  it("books for the signed-in tenant, never for an id in the body", async () => {
    service.bookVisit.mockResolvedValue({
      visit: { _id: VISIT_ID, startsAt: new Date(body.startsAt) },
    });
    const res = await book(signedIn("tenant", TENANT_ID), { ...body, tenantUserId: OWNER_ID });
    expect(res.status).toBe(201);
    expect(service.bookVisit).toHaveBeenCalledWith(
      expect.objectContaining({ tenantUserId: TENANT_ID, propertyId: PROPERTY_ID, unitId: null }),
    );
    expect(service.notifyVisitBooked).toHaveBeenCalledTimes(1);
  });

  it("answers 409 when the slot was just taken", async () => {
    service.bookVisit.mockRejectedValue(
      new service.VisitError("That time was just taken. Pick another.", 409),
    );
    const res = await book(signedIn("tenant", TENANT_ID));
    expect(res.status).toBe(409);
    expect(service.notifyVisitBooked).not.toHaveBeenCalled();
  });

  it("never leaks an unknown error's message", async () => {
    service.bookVisit.mockRejectedValue(
      Object.assign(new Error("E11000 duplicate key secret detail"), { code: 11000 }),
    );
    const res = await book(signedIn("tenant", TENANT_ID));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("E11000");
  });
});

describe("PATCH /api/v1/visits/:id", () => {
  const patch = (token: string | undefined, payload: unknown, id = VISIT_ID) =>
    PATCH(
      buildRequest(`/api/v1/visits/${id}`, { method: "PATCH", token, body: payload }),
      withParams(id),
    );
  const booked = {
    _id: VISIT_ID,
    propertyId: PROPERTY_ID,
    unitId: makeObjectId("unit"),
    tenantUserId: TENANT_ID,
    hostUserId: OWNER_ID,
    startsAt: new Date(Date.now() + 86_400_000),
    status: "booked",
  };

  it("404s on a malformed id", async () => {
    expect((await patch(signedIn("tenant", TENANT_ID), { action: "cancel" }, "x")).status).toBe(
      404,
    );
  });

  it("hides visits from people who are neither the tenant nor its staff", async () => {
    visitModel.findById.mockReturnValue(buildQuery(booked));
    service.canManageVisit.mockResolvedValue(false);
    const res = await patch(signedIn("tenant", makeObjectId("other")), { action: "cancel" });
    expect(res.status).toBe(404);
  });

  it("makes staff give the tenant a reason to cancel", async () => {
    visitModel.findById.mockReturnValue(buildQuery(booked));
    service.canManageVisit.mockResolvedValue(true);
    const res = await patch(signedIn("admin", OWNER_ID), { action: "cancel" });
    expect(res.status).toBe(400);
  });

  it("lets only staff record an outcome", async () => {
    visitModel.findById.mockReturnValue(buildQuery(booked));
    const res = await patch(signedIn("tenant", TENANT_ID), {
      action: "complete",
      outcome: "successful",
      reserve: true,
    });
    expect(res.status).toBe(403);
    expect(service.reserveUnitForVisit).not.toHaveBeenCalled();
  });

  it("refuses to change a closed visit", async () => {
    visitModel.findById.mockReturnValue(buildQuery({ ...booked, status: "cancelled" }));
    const res = await patch(signedIn("tenant", TENANT_ID), { action: "cancel" });
    expect(res.status).toBe(409);
  });
});
