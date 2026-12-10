import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { type CrmActor, CrmError, requireCan, requireDeveloper, seesMoney } from "@/lib/crm/actor";
import type { ApprovalRow } from "@/lib/crm/approvals";
import { requestApproval } from "@/lib/crm/approvals";
import {
  type AgingBuckets,
  agingOf,
  allocatePayment,
  applyCredit,
  cashflow,
  csvLine,
  type Instalment,
  latePenalty,
  monthsFrom,
  owedOn,
  readStatement,
  receiptNumber,
  type StatementLine,
} from "@/lib/crm/money-rules";
import { loadBooking, settingsOf } from "@/lib/crm/stock";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { DeveloperBooks, SalesAccount, SalesCounter, SalesReceipt } from "@/models/crm/Money";
import { SalesClient } from "@/models/crm/Sales";
import { Development, type PaymentMethod, Reservation } from "@/models/Development";
import { Unit } from "@/models/Unit";

/**
 * Money on development sales (CRM phase 4). Buyers pay the developer directly;
 * every payment recorded here gets a numbered receipt. Corrections are credit
 * notes (developer's approval) and debit notes; refunds after a cancellation
 * need approval too. Nothing dated in a closed period can be added.
 */

const MONEY = (value: number) => Math.round(value * 100) / 100;
const DAY_MS = 86_400_000;
type ReceiptKind = "receipt" | "credit_note" | "debit_note" | "refund";

interface BookingMoneyRow {
  _id: unknown;
  developerId: string;
  developmentId: string;
  unitId: string;
  clientId?: string;
  buyerUserId?: string;
  status: string;
  price: number;
  updatedAt?: Date;
  paidInFullAt?: Date | null;
  instalments: (Instalment & {
    payments: Record<string, unknown>[];
  })[];
  cancellation?: { refundDue?: number; refundedAt?: Date | null };
  finance?: { lender?: string; lenderType?: string; amount?: number; stage?: string };
}

async function nextNumber(developerId: string, kind: ReceiptKind): Promise<string> {
  const row = (await SalesCounter.findOneAndUpdate(
    { developerId, key: kind },
    { $inc: { value: 1 } },
    { upsert: true, new: true },
  ).lean()) as { value: number };
  return receiptNumber(kind, row.value);
}

async function closedThrough(developerId: string): Promise<Date | null> {
  const books = (await DeveloperBooks.findOne({ developerId }).select("closedThrough").lean()) as {
    closedThrough?: Date | null;
  } | null;
  return books?.closedThrough ?? null;
}

async function checkOpenPeriod(developerId: string, date: Date): Promise<void> {
  const closed = await closedThrough(developerId);
  if (closed && date.getTime() <= new Date(closed).getTime()) {
    throw new CrmError("That date is in a closed period.", 409);
  }
}

async function loadMoneyBooking(developerId: string, id: string): Promise<BookingMoneyRow> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(id)) throw new CrmError("Booking not found", 404);
  const row = (await Reservation.findOne({
    _id: id,
    developerId,
  }).lean()) as BookingMoneyRow | null;
  if (!row) throw new CrmError("Booking not found", 404);
  return row;
}

// ------------------------------------------------------------------ receipts

export interface PaymentInput {
  reservationId: string;
  amount: number;
  paidOn: Date;
  method: PaymentMethod;
  reference?: string;
  accountId?: string;
  lender?: string;
  etimsNumber?: string;
}

/**
 * Records a payment: it pays the oldest open instalments first, and a
 * numbered receipt is issued. The same reference is never recorded twice.
 */
export async function recordPayment(
  actor: CrmActor,
  input: PaymentInput,
): Promise<{ receiptId: string; number: string; paidInFull: boolean }> {
  requireCan(actor, "payments_record");
  const row = await loadMoneyBooking(actor.developerId, input.reservationId);
  return postPayment(actor.developerId, actor.userId, row, input);
}

async function postPayment(
  developerId: string,
  byUserId: string,
  row: BookingMoneyRow,
  input: PaymentInput,
): Promise<{ receiptId: string; number: string; paidInFull: boolean }> {
  if (row.status !== "confirmed" && row.status !== "sold") {
    throw new CrmError("Only a booked or sold unit takes payments.", 409);
  }
  const now = new Date();
  if (input.paidOn.getTime() > now.getTime() + 60_000) {
    throw new CrmError("The date can't be in the future", 400);
  }
  await checkOpenPeriod(developerId, input.paidOn);
  if (input.accountId) {
    const account = await SalesAccount.exists({ _id: input.accountId, developerId });
    if (!account) throw new CrmError("Choose one of your accounts", 400);
  }
  const reference = (input.reference ?? "").trim().toUpperCase();
  if (
    reference &&
    (await SalesReceipt.exists({ developerId, kind: "receipt", method: input.method, reference }))
  ) {
    throw new CrmError("A payment with this reference is already recorded.", 409);
  }
  let allocations: { number: number; amount: number }[];
  try {
    allocations = allocatePayment(row.instalments, input.amount);
  } catch {
    throw new CrmError("The amount is more than what is owed", 400);
  }
  const receiptId = new Types.ObjectId();
  const payment = {
    paidOn: input.paidOn,
    method: input.method,
    reference,
    receiptId: String(receiptId),
    recordedByUserId: byUserId,
    recordedAt: now,
  };
  const instalments = row.instalments.map((i) => {
    const share = allocations.find((a) => a.number === i.number);
    if (!share) return i;
    return {
      ...i,
      paidAmount: MONEY(i.paidAmount + share.amount),
      payments: [...(i.payments ?? []), { ...payment, amount: share.amount }],
    };
  });
  const paidInFull = owedOn(instalments) <= 0.009;
  const updated = await Reservation.updateOne(
    { _id: row._id, updatedAt: row.updatedAt, status: { $in: ["confirmed", "sold"] } },
    { $set: { instalments, ...(paidInFull && !row.paidInFullAt ? { paidInFullAt: now } : {}) } },
  );
  if ((updated?.modifiedCount ?? 0) === 0) {
    throw new CrmError("The plan changed while you were saving. Try again.", 409);
  }
  const number = await nextNumber(developerId, "receipt");
  try {
    await SalesReceipt.create({
      _id: receiptId,
      developerId,
      developmentId: row.developmentId,
      reservationId: String(row._id),
      clientId: row.clientId ?? "",
      kind: "receipt",
      number,
      amount: MONEY(input.amount),
      allocations,
      method: input.method,
      reference,
      accountId: input.accountId ?? "",
      lender: input.lender ?? "",
      paidOn: input.paidOn,
      etimsNumber: input.etimsNumber ?? "",
      recordedByUserId: byUserId,
    });
  } catch (error) {
    // Put the plan back: the receipt (and its reference) is what counts.
    await Reservation.updateOne({ _id: row._id }, { $set: { instalments: row.instalments } });
    if (error && typeof error === "object" && (error as { code?: number }).code === 11000) {
      throw new CrmError("A payment with this reference is already recorded.", 409);
    }
    throw error;
  }
  await recordAudit({
    actor: { userId: byUserId, role: "admin" },
    action: "crm.payment_recorded",
    entityType: "reservation",
    entityId: String(row._id),
    after: { number, amount: input.amount, method: input.method, reference, allocations },
  });
  const { onPayment } = await import("@/lib/crm/hooks");
  await onPayment(String(row._id)).catch((error: unknown) => console.error("[crm] payment", error));
  if (row.buyerUserId) {
    const amount = MONEY(input.amount).toLocaleString("en-KE");
    await notifyUser(row.buyerUserId, {
      type: "crm:payment",
      title: "Payment received",
      body: `KES ${amount} received. Receipt ${number}.`,
      localize: (t) => ({
        title: t("Payment received"),
        body: t("KES {amount} received. Receipt {number}.", { amount, number }),
      }),
      data: { eventId: `${String(receiptId)}:receipt`, reservationId: String(row._id) },
      link: "/dashboard/member/purchases",
      channels: ["in-app", "email"],
    });
  }
  return { receiptId: String(receiptId), number, paidInFull };
}

/** Finance adds a charge (debit note): a new line on the plan, due on the date given. */
export async function addDebitNote(
  actor: CrmActor,
  input: { reservationId: string; amount: number; reason: string; dueDate: Date },
): Promise<{ number: string }> {
  requireCan(actor, "notes_issue");
  const row = await loadMoneyBooking(actor.developerId, input.reservationId);
  return postDebitNote(actor.developerId, actor.userId, row, input);
}

async function postDebitNote(
  developerId: string,
  byUserId: string,
  row: BookingMoneyRow,
  input: { amount: number; reason: string; dueDate: Date },
): Promise<{ number: string }> {
  if (row.status !== "confirmed" && row.status !== "sold") {
    throw new CrmError("This booking can't be changed now.", 409);
  }
  if (!(input.amount > 0)) throw new CrmError("Enter the amount", 400);
  await checkOpenPeriod(developerId, new Date());
  const number = await nextNumber(developerId, "debit_note");
  const nextNo = row.instalments.reduce((max, i) => Math.max(max, i.number), 0) + 1;
  const updated = await Reservation.updateOne(
    { _id: row._id, updatedAt: row.updatedAt },
    {
      $push: {
        instalments: {
          number: nextNo,
          label: `${number}: ${input.reason}`.slice(0, 100),
          dueDate: input.dueDate,
          amount: MONEY(input.amount),
          paidAmount: 0,
          payments: [],
        },
      },
      $set: { paidInFullAt: null },
    },
  );
  if ((updated?.modifiedCount ?? 0) === 0) {
    throw new CrmError("The plan changed while you were saving. Try again.", 409);
  }
  await SalesReceipt.create({
    developerId,
    developmentId: row.developmentId,
    reservationId: String(row._id),
    clientId: row.clientId ?? "",
    kind: "debit_note",
    number,
    amount: MONEY(input.amount),
    allocations: [{ number: nextNo, amount: MONEY(input.amount) }],
    paidOn: new Date(),
    reason: input.reason,
    recordedByUserId: byUserId,
  });
  await recordAudit({
    actor: { userId: byUserId, role: "admin" },
    action: "crm.debit_note",
    entityType: "reservation",
    entityId: String(row._id),
    after: { number, amount: input.amount, reason: input.reason },
  });
  return { number };
}

/** Staff ask for a credit note (lowers what is owed); the developer approves. */
export async function requestCreditNote(
  actor: CrmActor,
  input: { reservationId: string; amount: number; reason: string },
): Promise<{ id: string }> {
  requireCan(actor, "notes_issue");
  const row = await loadMoneyBooking(actor.developerId, input.reservationId);
  if (!(input.amount > 0) || input.amount > owedOn(row.instalments) + 0.009) {
    throw new CrmError("The amount is more than what is owed", 400);
  }
  return requestApproval(actor, {
    kind: "credit_note",
    developmentId: row.developmentId,
    reservationId: input.reservationId,
    clientId: row.clientId ?? "",
    payload: { amount: MONEY(input.amount) },
    reason: input.reason,
  });
}

export async function applyCreditNote(
  developerId: string,
  approval: ApprovalRow,
  byUserId: string,
): Promise<void> {
  const row = await loadMoneyBooking(developerId, approval.reservationId ?? "");
  const amount = Number(approval.payload.amount);
  let instalments: Instalment[];
  try {
    instalments = applyCredit(row.instalments, amount);
  } catch {
    throw new CrmError("The amount is more than what is owed", 409);
  }
  await checkOpenPeriod(developerId, new Date());
  const updated = await Reservation.updateOne(
    { _id: row._id, updatedAt: row.updatedAt },
    {
      $set: {
        instalments: instalments.map((i, n) => ({ ...row.instalments[n], amount: i.amount })),
        price: MONEY(row.price - amount),
        ...(owedOn(instalments) <= 0.009 ? { paidInFullAt: new Date() } : {}),
      },
    },
  );
  if ((updated?.modifiedCount ?? 0) === 0) {
    throw new CrmError("The plan changed while you were saving. Try again.", 409);
  }
  const number = await nextNumber(developerId, "credit_note");
  await SalesReceipt.create({
    developerId,
    developmentId: row.developmentId,
    reservationId: String(row._id),
    clientId: row.clientId ?? "",
    kind: "credit_note",
    number,
    amount: MONEY(amount),
    paidOn: new Date(),
    reason: approval.reason ?? "",
    approvalId: String(approval._id),
    recordedByUserId: byUserId,
  });
  await recordAudit({
    actor: { userId: byUserId, role: "admin" },
    action: "crm.credit_note",
    entityType: "reservation",
    entityId: String(row._id),
    after: { number, amount, approvalId: String(approval._id) },
  });
}

/** After a cancellation, finance asks to record the refund paid back; the developer approves. */
export async function requestRefund(
  actor: CrmActor,
  input: {
    reservationId: string;
    amount: number;
    paidOn: Date;
    method: PaymentMethod;
    reference?: string;
  },
): Promise<{ id: string }> {
  requireCan(actor, "payments_record");
  const row = await loadMoneyBooking(actor.developerId, input.reservationId);
  if (row.status !== "cancelled") throw new CrmError("Only a cancelled booking is refunded.", 409);
  const due = await refundLeft(actor.developerId, row);
  if (!(input.amount > 0) || input.amount > due + 0.009) {
    throw new CrmError("The amount is more than the refund owed", 400);
  }
  return requestApproval(actor, {
    kind: "refund",
    developmentId: row.developmentId,
    reservationId: input.reservationId,
    clientId: row.clientId ?? "",
    payload: {
      amount: MONEY(input.amount),
      paidOn: input.paidOn.toISOString(),
      method: input.method,
      reference: input.reference ?? "",
    },
  });
}

async function refundLeft(developerId: string, row: BookingMoneyRow): Promise<number> {
  const refunds = (await SalesReceipt.find({
    developerId,
    reservationId: String(row._id),
    kind: "refund",
    voidedAt: null,
  })
    .select("amount")
    .lean()) as { amount: number }[];
  const done = refunds.reduce((sum, r) => sum + r.amount, 0);
  return MONEY((row.cancellation?.refundDue ?? 0) - done);
}

export async function applyRefund(
  developerId: string,
  approval: ApprovalRow,
  byUserId: string,
): Promise<void> {
  const row = await loadMoneyBooking(developerId, approval.reservationId ?? "");
  const amount = MONEY(Number(approval.payload.amount));
  const left = await refundLeft(developerId, row);
  if (!(amount > 0) || amount > left + 0.009) {
    throw new CrmError("The amount is more than the refund owed", 409);
  }
  const paidOn = new Date(String(approval.payload.paidOn));
  await checkOpenPeriod(developerId, paidOn);
  const number = await nextNumber(developerId, "refund");
  await SalesReceipt.create({
    developerId,
    developmentId: row.developmentId,
    reservationId: String(row._id),
    clientId: row.clientId ?? "",
    kind: "refund",
    number,
    amount,
    method: String(approval.payload.method ?? "other"),
    reference: String(approval.payload.reference ?? ""),
    paidOn,
    approvalId: String(approval._id),
    recordedByUserId: byUserId,
  });
  if (amount >= left - 0.009) {
    await Reservation.updateOne({ _id: row._id }, { $set: { "cancellation.refundedAt": paidOn } });
  }
  await recordAudit({
    actor: { userId: byUserId, role: "admin" },
    action: "crm.refund_recorded",
    entityType: "reservation",
    entityId: String(row._id),
    after: { number, amount, approvalId: String(approval._id) },
  });
}

// ------------------------------------------------------------------ statement

export interface StatementView {
  reservationId: string;
  clientName: string;
  projectName: string;
  unitName: string;
  price: number;
  paid: number;
  owed: number;
  overdue: number;
  lines: {
    date: string;
    kind: "due" | ReceiptKind;
    text: string;
    number: string;
    charge: number;
    payment: number;
    balance: number;
  }[];
  schedule: {
    number: number;
    label: string;
    dueDate: string;
    amount: number;
    paidAmount: number;
  }[];
  documents: { id: string; kind: ReceiptKind; number: string; amount: number; date: string }[];
}

/** A buyer's statement: the plan, every receipt and note, and the running balance. */
export async function statementOf(
  developerId: string,
  reservationId: string,
): Promise<StatementView> {
  const row = await loadMoneyBooking(developerId, reservationId);
  const [receipts, project, unit, client] = await Promise.all([
    SalesReceipt.find({ developerId, reservationId, voidedAt: null })
      .sort({ paidOn: 1, createdAt: 1 })
      .lean() as Promise<
      {
        _id: unknown;
        kind: ReceiptKind;
        number: string;
        amount: number;
        paidOn: Date;
        reason?: string;
        method?: string;
        reference?: string;
      }[]
    >,
    Development.findById(row.developmentId).select("name").lean() as Promise<{
      name?: string;
    } | null>,
    Unit.findById(row.unitId).select("name blockName").lean() as Promise<{
      name?: string;
      blockName?: string;
    } | null>,
    row.clientId && Types.ObjectId.isValid(row.clientId)
      ? (SalesClient.findById(row.clientId).select("name").lean() as Promise<{
          name?: string;
        } | null>)
      : Promise.resolve(null),
  ]);
  const now = new Date();
  type Line = StatementView["lines"][number];
  const events: Omit<Line, "balance">[] = [];
  // The original price is the first charge; credit notes lower it, debit notes add to it.
  const creditTotal = receipts
    .filter((r) => r.kind === "credit_note")
    .reduce((s, r) => s + r.amount, 0);
  const originalPrice = MONEY(row.price + creditTotal);
  const start = row.instalments.find((i) => i.number === 0)?.dueDate ?? now;
  events.push({
    date: new Date(start).toISOString(),
    kind: "due",
    text: "Purchase price",
    number: "",
    charge: originalPrice,
    payment: 0,
  });
  for (const r of receipts) {
    events.push({
      date: new Date(r.paidOn).toISOString(),
      kind: r.kind,
      text:
        r.kind === "receipt"
          ? `Payment${r.reference ? ` (${r.reference})` : ""}`
          : r.kind === "refund"
            ? "Refund"
            : (r.reason ?? ""),
      number: r.number,
      charge: r.kind === "debit_note" ? r.amount : r.kind === "refund" ? r.amount : 0,
      payment: r.kind === "receipt" || r.kind === "credit_note" ? r.amount : 0,
    });
  }
  events.sort((a, b) => a.date.localeCompare(b.date));
  let balance = 0;
  const lines = events.map((e) => {
    balance = MONEY(balance + e.charge - e.payment);
    return { ...e, balance };
  });
  const paid = MONEY(row.instalments.reduce((s, i) => s + i.paidAmount, 0));
  return {
    reservationId,
    clientName: client?.name ?? "",
    projectName: project?.name ?? "",
    unitName: unit ? [unit.name, unit.blockName].filter(Boolean).join(" · ") : "",
    price: row.price,
    paid,
    owed: owedOn(row.instalments),
    overdue: agingOf(row.instalments, now).total,
    lines,
    schedule: row.instalments.map((i) => ({
      number: i.number,
      label: i.label ?? "",
      dueDate: new Date(i.dueDate).toISOString(),
      amount: i.amount,
      paidAmount: i.paidAmount,
    })),
    documents: receipts.map((r) => ({
      id: String(r._id),
      kind: r.kind,
      number: r.number,
      amount: r.amount,
      date: new Date(r.paidOn).toISOString(),
    })),
  };
}

// ------------------------------------------------------------------ overview: arrears, cashflow

export interface MoneyOverview {
  totals: { sold: number; received: number; owed: number; overdue: number };
  aging: AgingBuckets;
  cashflow: { month: string; received: number; expected: number }[];
  arrears: {
    reservationId: string;
    clientName: string;
    projectName: string;
    unitName: string;
    overdue: number;
    oldestDue: string;
    aging: AgingBuckets;
  }[];
}

/** The developer's and finance's money page: totals, arrears aging, cashflow. */
export async function moneyOverview(
  actor: CrmActor,
  filter: { developmentId?: string } = {},
): Promise<MoneyOverview> {
  if (!seesMoney(actor)) throw new CrmError("You don't have access to this.", 403);
  await connectToDatabase();
  const query: Record<string, unknown> = {
    developerId: actor.developerId,
    status: { $in: ["confirmed", "sold"] },
  };
  if (filter.developmentId) query.developmentId = filter.developmentId;
  const bookings = (await Reservation.find(query)
    .select("developmentId unitId clientId price instalments")
    .limit(5000)
    .lean()) as BookingMoneyRow[];
  const now = new Date();
  const since = new Date(now.getTime() - 365 * DAY_MS);
  const receipts = (await SalesReceipt.find({
    developerId: actor.developerId,
    kind: "receipt",
    voidedAt: null,
    paidOn: { $gte: since },
    ...(filter.developmentId ? { developmentId: filter.developmentId } : {}),
  })
    .select("amount paidOn")
    .lean()) as { amount: number; paidOn: Date }[];
  const all = bookings.flatMap((b) => b.instalments);
  const aging = agingOf(all, now);
  const pastAndFuture = [
    ...monthsFrom(new Date(now.getTime() - 330 * DAY_MS), 12),
    ...monthsFrom(new Date(now.getTime() + 32 * DAY_MS), 11),
  ];
  const months = [...new Set(pastAndFuture)].sort();

  const late = bookings
    .map((b) => ({ b, aging: agingOf(b.instalments, now) }))
    .filter((x) => x.aging.total > 0.009)
    .sort((a, b) => b.aging.total - a.aging.total)
    .slice(0, 300);
  const names = await bookingNames(late.map((x) => x.b));
  return {
    totals: {
      sold: MONEY(bookings.reduce((s, b) => s + b.price, 0)),
      received: MONEY(all.reduce((s, i) => s + i.paidAmount, 0)),
      owed: owedOn(all),
      overdue: aging.total,
    },
    aging,
    cashflow: cashflow(receipts, all, months),
    arrears: late.map(({ b, aging: a }) => {
      const n = names.get(String(b._id));
      const oldest = b.instalments
        .filter((i) => i.amount - i.paidAmount > 0.009 && new Date(i.dueDate) < now)
        .sort((x, y) => new Date(x.dueDate).getTime() - new Date(y.dueDate).getTime())[0];
      return {
        reservationId: String(b._id),
        clientName: n?.client ?? "",
        projectName: n?.project ?? "",
        unitName: n?.unit ?? "",
        overdue: a.total,
        oldestDue: oldest ? new Date(oldest.dueDate).toISOString() : "",
        aging: a,
      };
    }),
  };
}

async function bookingNames(
  bookings: { _id: unknown; developmentId: string; unitId: string; clientId?: string }[],
): Promise<Map<string, { client: string; project: string; unit: string }>> {
  const clientIds = bookings
    .map((b) => b.clientId ?? "")
    .filter((id) => Types.ObjectId.isValid(id));
  const [clients, projects, units] = await Promise.all([
    SalesClient.find({ _id: { $in: clientIds } })
      .select("name")
      .lean() as Promise<{ _id: unknown; name: string }[]>,
    Development.find({ _id: { $in: [...new Set(bookings.map((b) => b.developmentId))] } })
      .select("name")
      .lean() as Promise<{ _id: unknown; name: string }[]>,
    Unit.find({ _id: { $in: bookings.map((b) => b.unitId) } })
      .select("name blockName")
      .lean() as Promise<{ _id: unknown; name: string; blockName?: string }[]>,
  ]);
  const c = new Map(clients.map((x) => [String(x._id), x.name]));
  const p = new Map(projects.map((x) => [String(x._id), x.name]));
  const u = new Map(
    units.map((x) => [String(x._id), [x.name, x.blockName].filter(Boolean).join(" · ")]),
  );
  return new Map(
    bookings.map((b) => [
      String(b._id),
      {
        client: c.get(b.clientId ?? "") ?? "",
        project: p.get(b.developmentId) ?? "",
        unit: u.get(b.unitId) ?? "",
      },
    ]),
  );
}

// ------------------------------------------------------------------ receipts list + export

export interface ReceiptListItem {
  id: string;
  kind: ReceiptKind;
  number: string;
  amount: number;
  method: string;
  reference: string;
  paidOn: string;
  reservationId: string;
  clientName: string;
  projectName: string;
  unitName: string;
  accountName: string;
  etimsNumber: string;
  reason: string;
}

export async function listReceipts(
  actor: CrmActor,
  filter: { from?: Date; to?: Date; developmentId?: string; kind?: ReceiptKind } = {},
): Promise<ReceiptListItem[]> {
  if (!seesMoney(actor) && !actor.permissions.includes("payments_record")) {
    throw new CrmError("You don't have access to this.", 403);
  }
  await connectToDatabase();
  const query: Record<string, unknown> = { developerId: actor.developerId, voidedAt: null };
  if (filter.developmentId) query.developmentId = filter.developmentId;
  if (filter.kind) query.kind = filter.kind;
  if (filter.from || filter.to) {
    query.paidOn = {
      ...(filter.from ? { $gte: filter.from } : {}),
      ...(filter.to ? { $lte: filter.to } : {}),
    };
  }
  const rows = (await SalesReceipt.find(query).sort({ paidOn: -1 }).limit(5000).lean()) as {
    _id: unknown;
    kind: ReceiptKind;
    number: string;
    amount: number;
    method?: string;
    reference?: string;
    paidOn: Date;
    reservationId: string;
    accountId?: string;
    etimsNumber?: string;
    reason?: string;
  }[];
  const bookings = (await Reservation.find({
    _id: { $in: [...new Set(rows.map((r) => r.reservationId))] },
  })
    .select("developmentId unitId clientId")
    .lean()) as { _id: unknown; developmentId: string; unitId: string; clientId?: string }[];
  const names = await bookingNames(bookings);
  const accounts = (await SalesAccount.find({ developerId: actor.developerId })
    .select("name")
    .lean()) as { _id: unknown; name: string }[];
  const accountName = new Map(accounts.map((a) => [String(a._id), a.name]));
  return rows.map((r) => {
    const n = names.get(r.reservationId);
    return {
      id: String(r._id),
      kind: r.kind,
      number: r.number,
      amount: r.amount,
      method: r.method ?? "",
      reference: r.reference ?? "",
      paidOn: new Date(r.paidOn).toISOString(),
      reservationId: r.reservationId,
      clientName: n?.client ?? "",
      projectName: n?.project ?? "",
      unitName: n?.unit ?? "",
      accountName: accountName.get(r.accountId ?? "") ?? "",
      etimsNumber: r.etimsNumber ?? "",
      reason: r.reason ?? "",
    };
  });
}

/** Receipts and notes as CSV (opens in Excel). */
export function receiptsCsv(rows: ReceiptListItem[]): string {
  const head = [
    "Date",
    "Number",
    "Type",
    "Client",
    "Project",
    "Unit",
    "Amount (KES)",
    "Method",
    "Reference",
    "Account",
    "eTIMS",
    "Reason",
  ];
  const body = rows.map((r) =>
    csvLine([
      r.paidOn.slice(0, 10),
      r.number,
      r.kind,
      r.clientName,
      r.projectName,
      r.unitName,
      r.amount,
      r.method,
      r.reference,
      r.accountName,
      r.etimsNumber,
      r.reason,
    ]),
  );
  return `﻿${[csvLine(head), ...body].join("\r\n")}\r\n`;
}

// ------------------------------------------------------------------ accounts, period close

export async function listAccounts(actor: CrmActor) {
  await connectToDatabase();
  return (await SalesAccount.find({ developerId: actor.developerId })
    .sort({ active: -1, name: 1 })
    .lean()) as {
    _id: unknown;
    kind: "bank" | "mpesa" | "cash";
    name: string;
    number?: string;
    bankName?: string;
    active: boolean;
  }[];
}

export async function saveAccount(
  actor: CrmActor,
  input: {
    id?: string;
    kind: "bank" | "mpesa" | "cash";
    name: string;
    number?: string;
    bankName?: string;
    active?: boolean;
  },
): Promise<{ id: string }> {
  requireDeveloper(actor);
  await connectToDatabase();
  if (input.id) {
    const result = await SalesAccount.updateOne(
      { _id: input.id, developerId: actor.developerId },
      {
        $set: {
          kind: input.kind,
          name: input.name,
          number: input.number ?? "",
          bankName: input.bankName ?? "",
          active: input.active ?? true,
        },
      },
    );
    if ((result?.matchedCount ?? 0) === 0) throw new CrmError("Account not found", 404);
    return { id: input.id };
  }
  const created = (await SalesAccount.create({
    developerId: actor.developerId,
    kind: input.kind,
    name: input.name,
    number: input.number ?? "",
    bankName: input.bankName ?? "",
  })) as { _id: unknown };
  return { id: String(created._id) };
}

/** Developer: nothing dated on or before this day can be added or changed. */
export async function closePeriod(actor: CrmActor, through: Date): Promise<void> {
  requireCan(actor, "periods_close");
  await connectToDatabase();
  const current = await closedThrough(actor.developerId);
  if (current && through.getTime() < new Date(current).getTime()) {
    throw new CrmError("A closed period can't be opened again.", 409);
  }
  if (through.getTime() > Date.now()) throw new CrmError("The date can't be in the future", 400);
  await DeveloperBooks.updateOne(
    { developerId: actor.developerId },
    {
      $set: { closedThrough: through },
      $push: { closes: { through, byUserId: actor.userId, at: new Date() } },
    },
    { upsert: true },
  );
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.period_closed",
    entityType: "developer_books",
    entityId: actor.developerId,
    before: { closedThrough: current },
    after: { closedThrough: through },
  });
}

export async function booksOf(actor: CrmActor) {
  await connectToDatabase();
  const books = (await DeveloperBooks.findOne({ developerId: actor.developerId }).lean()) as {
    closedThrough?: Date | null;
    closes?: { through: Date; byUserId: string; at: Date }[];
  } | null;
  return {
    closedThrough: books?.closedThrough ? new Date(books.closedThrough).toISOString() : null,
    closes: (books?.closes ?? []).map((c) => ({
      through: new Date(c.through).toISOString(),
      at: new Date(c.at).toISOString(),
    })),
  };
}

// ------------------------------------------------------------------ mortgage / bank finance

const FINANCE_STAGES = ["application", "offer_letter", "undertaking", "disbursing", "disbursed"];

/** The lender and the step reached (Application → … → Fully disbursed), with a note or file. */
export async function updateFinance(
  actor: CrmActor,
  input: {
    reservationId: string;
    lender?: string;
    lenderType?: "" | "bank" | "sacco" | "other";
    amount?: number;
    stage?: string;
    note?: string;
    fileKey?: string;
  },
): Promise<void> {
  requireCan(actor, "payments_record");
  const row = await loadBooking(actor, input.reservationId);
  const set: Record<string, unknown> = {};
  if (input.lender !== undefined) set["finance.lender"] = input.lender;
  if (input.lenderType !== undefined) set["finance.lenderType"] = input.lenderType;
  if (input.amount !== undefined) set["finance.amount"] = MONEY(input.amount);
  const push: Record<string, unknown> = {};
  if (input.stage) {
    if (!FINANCE_STAGES.includes(input.stage)) throw new CrmError("Choose a step", 400);
    set["finance.stage"] = input.stage;
    push["finance.steps"] = {
      stage: input.stage,
      at: new Date(),
      note: input.note ?? "",
      fileKey: input.fileKey ?? "",
      byUserId: actor.userId,
    };
  }
  await Reservation.updateOne(
    { _id: row._id },
    { ...(Object.keys(set).length ? { $set: set } : {}), ...(input.stage ? { $push: push } : {}) },
  );
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.finance_updated",
    entityType: "reservation",
    entityId: input.reservationId,
    after: { ...set },
  });
}

// ------------------------------------------------------------------ M-Pesa / bank statement

export interface StatementMatch extends StatementLine {
  paidOnIso: string;
  /** Already recorded (same reference). */
  recorded: boolean;
  /** The booking it most likely belongs to: by account number, then by phone. */
  reservationId: string;
  clientName: string;
  unitName: string;
  matchedBy: "" | "account" | "phone";
}

/**
 * Reads a statement (rows from an Excel or CSV export) and suggests the
 * booking for each payment. Finance confirms each one; nothing is recorded here.
 */
export async function matchStatement(
  actor: CrmActor,
  rows: unknown[][],
): Promise<StatementMatch[]> {
  requireCan(actor, "payments_record");
  await connectToDatabase();
  const lines = readStatement(rows).slice(0, 2000);
  const bookings = (await Reservation.find({
    developerId: actor.developerId,
    status: { $in: ["confirmed", "sold"] },
  })
    .select("_id unitId clientId instalments")
    .lean()) as { _id: unknown; unitId: string; clientId?: string; instalments: Instalment[] }[];
  const clients = (await SalesClient.find({
    developerId: actor.developerId,
    _id: { $in: bookings.map((b) => b.clientId).filter((id) => id && Types.ObjectId.isValid(id)) },
  })
    .select("name phones")
    .lean()) as { _id: unknown; name: string; phones: string[] }[];
  const units = (await Unit.find({ _id: { $in: bookings.map((b) => b.unitId) } })
    .select("name blockName")
    .lean()) as { _id: unknown; name: string; blockName?: string }[];
  const unitName = new Map(
    units.map((u) => [String(u._id), [u.name, u.blockName].filter(Boolean).join(" · ")]),
  );
  const clientById = new Map(clients.map((c) => [String(c._id), c]));
  const recorded = new Set(
    (
      (await SalesReceipt.find({
        developerId: actor.developerId,
        kind: "receipt",
        reference: { $in: lines.map((l) => l.reference.toUpperCase()) },
      })
        .select("reference")
        .lean()) as { reference: string }[]
    ).map((r) => r.reference),
  );
  const digits = (value: string) => value.replace(/\D/g, "").slice(-9);
  return lines.map((line) => {
    const account = line.account.trim().toLowerCase();
    let match = account
      ? bookings.find((b) => {
          const id = String(b._id).toLowerCase();
          const unit = (unitName.get(b.unitId) ?? "").toLowerCase().split(" · ")[0];
          return account === id.slice(-6) || (unit && account === unit);
        })
      : undefined;
    let matchedBy: StatementMatch["matchedBy"] = match ? "account" : "";
    if (!match && line.phone) {
      const tail = digits(line.phone);
      const owners = bookings.filter((b) =>
        (clientById.get(b.clientId ?? "")?.phones ?? []).some((p) => digits(p) === tail),
      );
      if (owners.length === 1) {
        match = owners[0];
        matchedBy = "phone";
      }
    }
    return {
      ...line,
      paidOnIso: line.paidOn.toISOString(),
      recorded: recorded.has(line.reference.toUpperCase()),
      reservationId: match ? String(match._id) : "",
      clientName: match ? (clientById.get(match.clientId ?? "")?.name ?? "") : "",
      unitName: match ? (unitName.get(match.unitId) ?? "") : "",
      matchedBy,
    };
  });
}

// ------------------------------------------------------------------ daily: penalties, reminders

/**
 * Daily: the late penalty (only where the developer switched it on) is added
 * once per overdue instalment as a debit note.
 */
export async function runLatePenalties(now: Date): Promise<{ added: number }> {
  await connectToDatabase();
  const projects = (await Development.find({ "sales.latePenalty.enabled": true })
    .select("_id developerId sales")
    .lean()) as { _id: unknown; developerId: string; sales?: Record<string, never> }[];
  let added = 0;
  for (const project of projects) {
    const rule = settingsOf(project).latePenalty;
    const bookings = (await Reservation.find({
      developmentId: String(project._id),
      status: { $in: ["confirmed", "sold"] },
      "instalments.dueDate": { $lt: new Date(now.getTime() - rule.graceDays * DAY_MS) },
    }).lean()) as BookingMoneyRow[];
    for (const booking of bookings) {
      for (const instalment of booking.instalments) {
        // Penalties are never charged on a penalty line.
        if ((instalment.label ?? "").startsWith("Late penalty")) continue;
        const penalty = latePenalty(instalment, rule, now);
        if (penalty <= 0) continue;
        const key = `Late penalty #${instalment.number}`;
        if (booking.instalments.some((i) => (i.label ?? "").includes(key))) continue;
        try {
          const fresh = await loadMoneyBooking(project.developerId, String(booking._id));
          if (fresh.instalments.some((i) => (i.label ?? "").includes(key))) continue;
          await postDebitNote(project.developerId, "system", fresh, {
            amount: penalty,
            reason: key,
            dueDate: now,
          });
          added += 1;
        } catch (error) {
          console.error("[crm] late penalty", error);
        }
        break; // One change per booking per run keeps the plan's version check simple.
      }
    }
  }
  return { added };
}

/**
 * Daily: reminders by email for buyers who have no account yet (buyers with an
 * account get them from `runInstalmentReminders`): 3 days before, on the day,
 * then weekly for 4 weeks.
 */
export async function runClientReminders(now: Date): Promise<{ sent: number }> {
  await connectToDatabase();
  const soon = new Date(now.getTime() + 4 * DAY_MS);
  const rows = (await Reservation.find({
    status: { $in: ["confirmed", "sold"] },
    buyerUserId: "",
    clientId: { $ne: "" },
    instalments: { $elemMatch: { dueDate: { $lte: soon } } },
  })
    .select("_id developerId developmentId clientId instalments")
    .limit(2000)
    .lean()) as BookingMoneyRow[];
  const { sendPlainEmail } = await import("@/lib/crm/messages");
  const today = Math.floor(now.getTime() / DAY_MS);
  let sent = 0;
  for (const row of rows) {
    if (!Types.ObjectId.isValid(row.clientId ?? "")) continue;
    const client = (await SalesClient.findById(row.clientId).select("name email").lean()) as {
      name?: string;
      email?: string;
    } | null;
    if (!client?.email) continue;
    const project = (await Development.findById(row.developmentId).select("name").lean()) as {
      name?: string;
    } | null;
    for (const instalment of row.instalments) {
      const left = MONEY(instalment.amount - instalment.paidAmount);
      if (left <= 0) continue;
      const daysLate = today - Math.floor(new Date(instalment.dueDate).getTime() / DAY_MS);
      let kind = "";
      if (daysLate === -3) kind = "before";
      else if (daysLate === 0) kind = "due";
      else if (daysLate > 0 && daysLate % 7 === 0 && daysLate / 7 <= 4)
        kind = `late-${daysLate / 7}`;
      if (!kind) continue;
      const amount = left.toLocaleString("en-KE");
      const due = new Date(instalment.dueDate).toISOString().slice(0, 10);
      const ok = await sendPlainEmail({
        developerId: row.developerId,
        to: client.email,
        dedupeKey: `${String(row._id)}:${instalment.number}:${kind}`,
        subject: kind.startsWith("late") ? "Payment overdue" : "Payment due",
        text: kind.startsWith("late")
          ? `Dear ${client.name ?? "buyer"},\n\nKES ${amount} for your home in ${project?.name ?? "the project"} was due on ${due}. Please pay the developer and keep your reference.`
          : `Dear ${client.name ?? "buyer"},\n\nKES ${amount} for your home in ${project?.name ?? "the project"} is due on ${due}.`,
      });
      if (ok) sent += 1;
    }
  }
  return { sent };
}
