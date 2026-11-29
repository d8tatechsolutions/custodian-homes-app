/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken, withParams } from "@/test/utils/api-request";
import { activeAssignment } from "@/test/utils/assignment-mocks";
import { makeInvoice, makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/Lease", () => ({ Lease: getModelStubs().lease }));

import { DELETE, GET, PATCH } from "@/app/api/v1/invoices/[id]/route";
import { NOT_ASSIGNED_MESSAGE } from "@/lib/not-assigned";

const { user, invoice: invoiceStub, managementAssignment } = getModelStubs();

const OWNER_ID = makeObjectId("admin");
const CARETAKER_ID = makeObjectId("caretaker");
const OTHER_OWNER_ID = makeObjectId("other-owner");
const PROPERTY_ID = makeObjectId("p1");
const INVOICE_ID = makeObjectId("invoice");
const INVALID_ID = "not-an-objectid";

function ownerDoc() {
  const doc = makeUser({ _id: OWNER_ID, role: "admin" });
  managementAssignment.find.mockReturnValue(
    buildQuery([
      activeAssignment({
        principalUserId: OWNER_ID,
        accessRole: "admin",
        propertyId: PROPERTY_ID,
        permissions: ["invoice:read", "invoice:manage"],
      }),
    ]),
  );
  return doc;
}

function caretakerDoc() {
  return makeUser({
    _id: CARETAKER_ID,
    role: "caretaker",
    privileges: ["manage_invoices"],
  });
}

function draftInvoice() {
  return makeInvoice({
    _id: INVOICE_ID,
    ownerId: OWNER_ID,
    propertyId: PROPERTY_ID,
    status: "draft",
    // Far-future due date keeps the derived status "pending" once a draft is
    // edited to "pending", independent of the date the suite runs.
    dueDate: new Date("2099-01-01T00:00:00.000Z"),
  });
}

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

describe("GET /api/v1/invoices/[id]", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("400 for an invalid id", async () => {
    const res = await GET(buildRequest(`/api/v1/invoices/${INVALID_ID}`), withParams(INVALID_ID));
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error).toBe("Invalid invoice id");
  });

  it("401 when unauthenticated", async () => {
    const res = await GET(buildRequest(`/api/v1/invoices/${INVOICE_ID}`), withParams(INVOICE_ID));
    expect(res.status).toBe(401);
  });

  it("404 when absent", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(null));
    const res = await GET(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, { token: signToken(OWNER_ID) }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(404);
  });

  it("404 for another owner's invoice (existence hidden)", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(
      buildQuery(makeInvoice({ _id: INVOICE_ID, ownerId: OTHER_OWNER_ID })),
    );
    const res = await GET(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, { token: signToken(OWNER_ID) }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(404);
  });

  it("200 for an owner's own invoice", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,

          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));
    const res = await GET(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, { token: signToken(OWNER_ID) }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
    const body = await json(res);
    expect((body.data as { ownerId?: string }).ownerId).toBe(OWNER_ID);
  });

  it("200 for an in-scope caretaker (assigned property of the managing owner)", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: CARETAKER_ID,

          accessRole: "caretaker",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));
    const res = await GET(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, { token: signToken(CARETAKER_ID) }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
  });

  it("200 for an in-scope admin (assigned property)", async () => {
    const SCOPED_ADMIN_ID = makeObjectId("scoped-admin");
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: SCOPED_ADMIN_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: SCOPED_ADMIN_ID,

          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));
    const res = await GET(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, { token: signToken(SCOPED_ADMIN_ID) }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
  });

  it("404 for a caretaker whose managing owner does not own the invoice", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        activeAssignment({
          principalUserId: CARETAKER_ID,
          accessRole: "caretaker",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:read"],
        }),
      ]),
    );
    invoiceStub.findById.mockReturnValue(
      buildQuery(
        makeInvoice({
          _id: INVOICE_ID,
          ownerId: OTHER_OWNER_ID,
          propertyId: makeObjectId("foreign"),
        }),
      ),
    );
    const res = await GET(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, { token: signToken(CARETAKER_ID) }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(404);
  });
});

describe("PATCH /api/v1/invoices/[id]", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("403 for a mismatched origin", async () => {
    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        headers: { origin: "http://evil.example" },
        body: { notes: "x" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(403);
  });

  it("400 for an invalid id", async () => {
    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVALID_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { notes: "x" },
      }),
      withParams(INVALID_ID),
    );
    expect(res.status).toBe(400);
  });

  it("404 when absent", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(null));
    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { notes: "x" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(404);
  });

  it("403 when staff with no assignments PATCH an existing invoice", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));

    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(CARETAKER_ID),
        body: { notes: "x" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(403);
    const body = await json(res);
    expect(body.error).toBe(NOT_ASSIGNED_MESSAGE);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("404 when an assigned staff member PATCHes an invoice outside their scope", async () => {
    const FOREIGN_PROPERTY_ID = makeObjectId("foreign");
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        activeAssignment({
          principalUserId: CARETAKER_ID,
          accessRole: "caretaker",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
        }),
      ]),
    );
    invoiceStub.findById.mockReturnValue(
      buildQuery(
        makeInvoice({
          _id: INVOICE_ID,
          ownerId: OWNER_ID,
          propertyId: FOREIGN_PROPERTY_ID,
        }),
      ),
    );

    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(CARETAKER_ID),
        body: { notes: "x" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(404);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("403 for another owner's invoice", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(
      buildQuery(makeInvoice({ _id: INVOICE_ID, ownerId: OTHER_OWNER_ID })),
    );
    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { notes: "x" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(404);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("409 when the invoice is already paid", async () => {
    const paidInvoice = makeInvoice({ _id: INVOICE_ID, ownerId: OWNER_ID, status: "paid" });
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,

          accessRole: "admin",
          scopeType: "property",
          propertyId: paidInvoice.propertyId,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(paidInvoice));
    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { notes: "x" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.error).toBe(
      "Only draft invoices can be edited. Issued invoices can be paid or voided.",
    );
  });

  it("409 when the invoice is void", async () => {
    const voidInvoice = makeInvoice({ _id: INVOICE_ID, ownerId: OWNER_ID, status: "void" });
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,

          accessRole: "admin",
          scopeType: "property",
          propertyId: voidInvoice.propertyId,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(voidInvoice));
    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { notes: "x" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(409);
  });

  it("400 for an invalid payload on a draft", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,

          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));
    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { amountDue: -10 },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error).toBe("Invalid invoice payload");
  });

  it("edits a draft but strips immutable identity fields", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery({ ...draftInvoice(), amountDue: 27000, notes: "late fee" }),
    );

    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: {
          amountDue: 27000,
          notes: "late fee",
          invoiceNumber: "INV-SPOOF",
          tenantId: makeObjectId("spoof"),
          propertyId: makeObjectId("spoof"),
          leaseId: makeObjectId("spoof"),
          ownerId: OTHER_OWNER_ID,
        },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
    const [filter, updateData] = invoiceStub.findOneAndUpdate.mock.calls[0] as [
      unknown,
      Record<string, unknown>,
    ];
    // Guarded on draft so a concurrent issue is never overwritten.
    expect(filter).toEqual({ _id: INVOICE_ID, status: "draft" });
    expect(updateData).toEqual({
      amountDue: 27000,
      serviceChargeAmount: 0,
      rentAmount: 27000,
      notes: "late fee",
    });
    const body = await json(res);
    expect((body.data as { status?: string }).status).toBe("draft");
  });

  it("409 when a status change is attempted through PATCH (use Issue)", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));

    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { status: "pending" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(409);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("409 when editing an issued (unpaid) invoice", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery({ ...draftInvoice(), status: "pending" }));

    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { notes: "x" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(409);
  });

  it("moves a draft to another billed month and re-derives its due date", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(buildQuery(draftInvoice()));

    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { period: "2026-01" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
    const updateData = invoiceStub.findOneAndUpdate.mock.calls[0][1] as Record<string, unknown>;
    expect(updateData.period).toBe("2026-01");
    expect(updateData.dueDate).toEqual(new Date(Date.UTC(2026, 1, 5)));
  });

  it("400 when moving a draft to a future month", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));

    const res = await PATCH(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "PATCH",
        token: signToken(OWNER_ID),
        body: { period: "2099-01" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(400);
  });
});

describe("DELETE /api/v1/invoices/[id]", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("400 for an invalid id", async () => {
    const res = await DELETE(
      buildRequest(`/api/v1/invoices/${INVALID_ID}`, { method: "DELETE" }),
      withParams(INVALID_ID),
    );
    expect(res.status).toBe(400);
  });

  it("404 when absent", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(null));
    const res = await DELETE(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "DELETE",
        token: signToken(OWNER_ID),
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(404);
  });

  it("403 when staff with no assignments DELETE an existing invoice", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));

    const res = await DELETE(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "DELETE",
        token: signToken(CARETAKER_ID),
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(403);
    const body = await json(res);
    expect(body.error).toBe(NOT_ASSIGNED_MESSAGE);
    expect(invoiceStub.softDeleteById).not.toHaveBeenCalled();
  });

  it("404 when an assigned staff member DELETEs an invoice outside their scope", async () => {
    const FOREIGN_PROPERTY_ID = makeObjectId("foreign");
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        activeAssignment({
          principalUserId: CARETAKER_ID,
          accessRole: "caretaker",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
        }),
      ]),
    );
    invoiceStub.findById.mockReturnValue(
      buildQuery(
        makeInvoice({
          _id: INVOICE_ID,
          ownerId: OWNER_ID,
          propertyId: FOREIGN_PROPERTY_ID,
        }),
      ),
    );

    const res = await DELETE(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "DELETE",
        token: signToken(CARETAKER_ID),
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(404);
    expect(invoiceStub.softDeleteById).not.toHaveBeenCalled();
  });

  it("409 for a non-draft invoice", async () => {
    const nonDraftInvoice = makeInvoice({ _id: INVOICE_ID, ownerId: OWNER_ID, status: "pending" });
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,

          accessRole: "admin",
          scopeType: "property",
          propertyId: nonDraftInvoice.propertyId,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(nonDraftInvoice));
    const res = await DELETE(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "DELETE",
        token: signToken(OWNER_ID),
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.error).toBe("Only draft invoices can be deleted");
    expect(body.error).toBe("Only draft invoices can be deleted");
    expect(invoiceStub.softDeleteById).not.toHaveBeenCalled();
  });

  it("200 and soft-deletes a draft invoice", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: OWNER_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: OWNER_ID,

          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:manage", "invoice:read"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(draftInvoice()));
    invoiceStub.softDeleteById.mockResolvedValue({ acknowledged: true });

    const res = await DELETE(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
        method: "DELETE",
        token: signToken(OWNER_ID),
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
    expect(invoiceStub.softDeleteById).toHaveBeenCalledWith(INVOICE_ID);
    const body = await json(res);
    expect(body.message).toBe("Invoice deleted");
  });

  it("429 after the per-IP rate limit is exhausted", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(null));
    let lastStatus = 0;
    for (let i = 0; i < 21; i += 1) {
      const res = await DELETE(
        buildRequest(`/api/v1/invoices/${INVOICE_ID}`, {
          method: "DELETE",
          token: signToken(OWNER_ID),
          headers: { "x-forwarded-for": "203.0.113.18" },
        }),
        withParams(INVOICE_ID),
      );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
