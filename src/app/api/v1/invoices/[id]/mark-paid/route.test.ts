/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken, withParams } from "@/test/utils/api-request";
import { activeAssignment } from "@/test/utils/assignment-mocks";
import { makeInvoice, makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/audit", () => ({
  writeAuditEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/audit-records", () => ({
  recordInvoiceAudit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/notifications", () => ({
  notifyInvoicePaid: vi.fn().mockResolvedValue(true),
  notifyUser: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/InvoicePayment", () => ({
  InvoicePayment: getModelStubs().invoicePayment,
  TenantCredit: getModelStubs().tenantCredit,
}));
vi.mock("@/models/ManagerAppointment", () => ({
  ManagerAppointment: getModelStubs().managerAppointment,
}));
vi.mock("@/models/Invoice", () => ({ Invoice: getModelStubs().invoice }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));

import { POST } from "@/app/api/v1/invoices/[id]/mark-paid/route";
import { recordInvoiceAudit } from "@/lib/audit-records";
import { NOT_ASSIGNED_MESSAGE } from "@/lib/not-assigned";
import { notifyInvoicePaid } from "@/lib/notifications";

const { user, property, invoice: invoiceStub, managementAssignment } = getModelStubs();
const ledger = getModelStubs().invoicePayment;
/** The invoice update: `$set` in the payment ledger's writes. */
const setOf = (update: unknown) =>
  ((update as { $set?: Record<string, unknown> }).$set ?? update) as Record<string, unknown>;
const notifyInvoicePaidMock = vi.mocked(notifyInvoicePaid);

const OWNER_ID = makeObjectId("admin");
const CARETAKER_ID = makeObjectId("caretaker");
const ADMIN_ID = makeObjectId("admin");
const PROPERTY_ID = makeObjectId("p1");
const OTHER_PROPERTY_ID = makeObjectId("p2");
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
        permissions: ["invoice:mark-paid"],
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

function pendingInvoice() {
  return makeInvoice({
    _id: INVOICE_ID,
    ownerId: OWNER_ID,
    propertyId: PROPERTY_ID,
    status: "pending",
    amountDue: 25000,
  });
}

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

describe("POST /api/v1/invoices/[id]/mark-paid", () => {
  beforeEach(() => {
    resetModelStubs();
    notifyInvoicePaidMock.mockClear();
  });

  it("403 for a mismatched origin", async () => {
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        headers: { origin: "http://evil.example" },
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(403);
  });

  it("400 for an invalid invoice id", async () => {
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVALID_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {},
      }),
      withParams(INVALID_ID),
    );
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error).toBe("Invalid invoice id");
  });

  it("401 when unauthenticated", async () => {
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, { method: "POST", body: {} }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(401);
  });

  it("404 when the invoice is missing", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(null));
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(404);
  });

  it("403 for a caretaker with no active assignments", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(CARETAKER_ID),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(403);
    const body = await json(res);
    expect(body.error).toBe(NOT_ASSIGNED_MESSAGE);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("403 for staff with no active assignments even when the invoice does not exist", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(null));
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(CARETAKER_ID),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(403);
    const body = await json(res);
    expect(body.error).toBe(NOT_ASSIGNED_MESSAGE);
    expect(invoiceStub.findById).not.toHaveBeenCalled();
  });

  it("409 when the invoice is already paid", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(
      buildQuery(
        makeInvoice({
          _id: INVOICE_ID,
          ownerId: OWNER_ID,
          propertyId: PROPERTY_ID,
          status: "paid",
        }),
      ),
    );
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.error).toBe("Invoice is already paid");
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("409 when the invoice is void", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(
      buildQuery(
        makeInvoice({
          _id: INVOICE_ID,
          ownerId: OWNER_ID,
          propertyId: PROPERTY_ID,
          status: "void",
        }),
      ),
    );
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.error).toBe("Invoice is void");
  });

  it("400 for an invalid payment payload", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { method: "bitcoin" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error).toBe("Invalid payment payload");
  });

  it("400 when a non-cash method has no transaction reference", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { method: "M-Pesa", notes: "paid via M-Pesa" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error).toBe("Invalid payment payload");
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("marks a pending invoice paid with full amount and owner audit stamps", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    const paid = { ...pendingInvoice(), status: "paid", amountPaid: 25000 };
    invoiceStub.findOneAndUpdate.mockReturnValue(buildQuery(paid));

    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { method: "M-Pesa", reference: "QK12ABC3XY", notes: "paid via M-Pesa" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
    const [filter, update] = invoiceStub.findOneAndUpdate.mock.calls[0] as [unknown, unknown];
    const updateData = setOf(update);
    expect(filter).toEqual({
      _id: INVOICE_ID,
      status: { $in: ["pending", "new"] },
      amountPaid: 0,
    });
    expect(updateData.status).toBe("paid");
    expect(updateData.amountPaid).toBe(25000);
    expect(updateData.paidAt).toBeInstanceOf(Date);
    expect(updateData.paidBy).toBe(OWNER_ID);
    expect(updateData.paidByRole).toBe("admin");
    expect(updateData.method).toBe("M-Pesa");
    // One record per payment, with its reference and notes (decision PAY-4).
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 25000,
        method: "M-Pesa",
        reference: "QK12ABC3XY",
        notes: "paid via M-Pesa",
        status: "recorded",
      }),
    );
    const body = await json(res);
    expect((body.data as { status?: string }).status).toBe("paid");
    expect(notifyInvoicePaidMock).toHaveBeenCalledTimes(1);
    expect(notifyInvoicePaidMock).toHaveBeenCalledWith(
      expect.objectContaining({ _id: INVOICE_ID, status: "paid" }),
    );
    // Every hand-recorded payment lands in the history, with who recorded it.
    expect(vi.mocked(recordInvoiceAudit)).toHaveBeenCalledWith(
      expect.anything(),
      { userId: OWNER_ID, role: "admin" },
      "invoice.payment_recorded",
      expect.objectContaining({ _id: INVOICE_ID }),
      expect.objectContaining({ _id: INVOICE_ID }),
      expect.objectContaining({ status: "paid" }),
      expect.objectContaining({ amountThisPayment: expect.any(Number) }),
    );
  });

  it("uses custom amount and explicit paidAt and persists reference/description", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery({ ...pendingInvoice(), status: "paid" }),
    );

    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {
          method: "Bank",
          amount: 12000,
          paidAt: "2026-09-15T10:00:00.000Z",
          reference: "REF123",
          description: "September rent",
          amountPaid: 999999,
        },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
    const updateData = setOf(invoiceStub.findOneAndUpdate.mock.calls[0][1]);
    expect(updateData.amountPaid).toBe(12000);
    expect(updateData.status).toBe("pending");
    expect(updateData.paidAt).toEqual(new Date("2026-09-15T10:00:00.000Z"));
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({ reference: "REF123", notes: "September rent", amount: 12000 }),
    );
  });

  it("keeps a partially paid invoice pending and skips the paid notification", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery({ ...pendingInvoice(), status: "pending", amountPaid: 5000 }),
    );

    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { method: "Cash", amount: 5000, reference: "RCPT-1" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
    const updateData = setOf(invoiceStub.findOneAndUpdate.mock.calls[0][1]);
    expect(updateData.status).toBe("pending");
    expect(updateData.amountPaid).toBe(5000);
    expect(notifyInvoicePaidMock).not.toHaveBeenCalled();
  });

  it("accumulates onto an existing partial balance and settles when complete", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery({ ...pendingInvoice(), amountPaid: 5000 }));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery({ ...pendingInvoice(), status: "paid", amountPaid: 25000 }),
    );

    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { method: "Cash", amount: 20000, reference: "RCPT-2" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
    const [filter, update] = invoiceStub.findOneAndUpdate.mock.calls[0] as [unknown, unknown];
    const updateData = setOf(update);
    expect(filter).toEqual({
      _id: INVOICE_ID,
      status: { $in: ["pending", "new"] },
      amountPaid: 5000,
    });
    expect(updateData.status).toBe("paid");
    expect(updateData.amountPaid).toBe(25000);
    expect(notifyInvoicePaidMock).toHaveBeenCalledTimes(1);
  });

  it("400 when the amount exceeds the outstanding balance", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));

    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { method: "Cash", amount: 30000 },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error).toBe("Amount exceeds the outstanding balance");
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects a future paidAt with 400", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { paidAt: future },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(400);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("defaults amountPaid to amountDue when amount is omitted", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery({ ...pendingInvoice(), status: "paid" }),
    );

    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: { description: "full payment" },
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
    const updateData = setOf(invoiceStub.findOneAndUpdate.mock.calls[0][1]);
    expect(updateData.amountPaid).toBe(25000);
    expect(updateData.paidAt).toBeInstanceOf(Date);
    expect(ledger.create).toHaveBeenCalledWith(expect.objectContaining({ notes: "full payment" }));
  });

  it("409 for a draft: drafts must be issued before a payment is recorded", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(
      buildQuery(
        makeInvoice({
          _id: INVOICE_ID,
          ownerId: OWNER_ID,
          propertyId: PROPERTY_ID,
          status: "draft",
        }),
      ),
    );
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery(
        makeInvoice({
          _id: INVOICE_ID,
          ownerId: OWNER_ID,
          propertyId: PROPERTY_ID,
          status: "paid",
        }),
      ),
    );

    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(OWNER_ID),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe("Issue the draft before recording a payment");
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("an in-scope caretaker marks an attached invoice paid as caretaker", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: CARETAKER_ID,
          accessRole: "caretaker",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:mark-paid"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery({ ...pendingInvoice(), status: "paid" }),
    );

    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(CARETAKER_ID),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    // A caretaker's entry waits for the owner or manager (decision PAY-2).
    expect(res.status).toBe(200);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
    expect(ledger.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: "pending_confirmation", recordedByRole: "caretaker" }),
    );
    const body = await json(res);
    expect((body.payment as { pendingConfirmation?: boolean }).pendingConfirmation).toBe(true);
  });

  it("403 when a caretaker marks an invoice outside their assigned properties", async () => {
    user.findById.mockReturnValue(buildQuery(caretakerDoc()));
    property.find.mockReturnValue(buildQuery([{ _id: OTHER_PROPERTY_ID }]));
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice())); // invoice on PROPERTY_ID
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(CARETAKER_ID),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(403);
    const body = await json(res);
    expect(body.error).toBe(NOT_ASSIGNED_MESSAGE);
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("an in-scope admin marks an invoice paid on their assigned property", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: ADMIN_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: ADMIN_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: PROPERTY_ID,
          permissions: ["invoice:mark-paid"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice()));
    invoiceStub.findOneAndUpdate.mockReturnValue(
      buildQuery({ ...pendingInvoice(), status: "paid" }),
    );
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(ADMIN_ID, { role: "admin" }),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(200);
  });

  it("403 when an admin marks an invoice outside their assignment scope", async () => {
    user.findById.mockReturnValue(buildQuery(makeUser({ _id: ADMIN_ID, role: "admin" })));
    managementAssignment.find.mockReturnValue(
      buildQuery([
        {
          principalUserId: ADMIN_ID,
          accessRole: "admin",
          scopeType: "property",
          propertyId: OTHER_PROPERTY_ID,
          permissions: ["invoice:mark-paid"],
          status: "active",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: null,
        },
      ]),
    );
    invoiceStub.findById.mockReturnValue(buildQuery(pendingInvoice())); // invoice on PROPERTY_ID
    const res = await POST(
      buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
        method: "POST",
        token: signToken(ADMIN_ID, { role: "admin" }),
        body: {},
      }),
      withParams(INVOICE_ID),
    );
    expect(res.status).toBe(403);
    const body = await json(res);
    expect(body.error).toBe("Forbidden");
    expect(invoiceStub.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("429 after the per-IP rate limit is exhausted", async () => {
    user.findById.mockReturnValue(buildQuery(ownerDoc()));
    invoiceStub.findById.mockReturnValue(buildQuery(null));
    let lastStatus = 0;
    for (let i = 0; i < 21; i += 1) {
      const res = await POST(
        buildRequest(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
          method: "POST",
          token: signToken(OWNER_ID),
          headers: { "x-forwarded-for": "203.0.113.13" },
          body: {},
        }),
        withParams(INVOICE_ID),
      );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
