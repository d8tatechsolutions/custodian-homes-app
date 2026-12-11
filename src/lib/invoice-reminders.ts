import { addTo, codeAmount, codeTotals, type MoneyTotals } from "@/lib/currency";
import { OPEN_INVOICE_STATUSES } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { Invoice } from "@/models/Invoice";
import { ManagerAppointment } from "@/models/ManagerAppointment";
import { Tenant } from "@/models/Tenant";

/**
 * Rent reminders (client decision INV-5, 2026-12-03), run once a day:
 * - the tenant: 3 days before the due date, on the due date, and once a week
 *   while it stays unpaid (at most 4 times);
 * - the owner and the property manager: one summary a day of what is overdue.
 * Each tenant reminder is claimed on the invoice (`remindersSent`) before it
 * is sent, so a second run the same day sends nothing again. The first
 * overdue notice is the existing "overdue-invoices" step.
 */

const DAY_MS = 86_400_000;
export const MAX_OVERDUE_REMINDERS = 4;
const MONEY = (value: number) => Math.round(value * 100) / 100;

interface InvoiceRow {
  _id: unknown;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  invoiceNumber?: string;
  amountDue: number;
  amountPaid?: number;
  currency?: string;
  dueDate: Date;
  remindersSent?: string[];
}

const dayStart = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/**
 * Which reminder an invoice is due for today, if any. Pure.
 * "before" 3 days ahead, "due" on the day, "overdue-1".."overdue-4" after each
 * full week unpaid (a missed day catches up with the latest week only).
 */
export function reminderFor(dueDate: Date, now: Date, sent: string[] = []): string | null {
  const days = Math.round((dayStart(new Date(dueDate)) - dayStart(now)) / DAY_MS);
  let key: string | null = null;
  if (days === 3) key = "before";
  else if (days === 0) key = "due";
  else if (days < 0) {
    const weeks = Math.min(MAX_OVERDUE_REMINDERS, Math.floor(-days / 7));
    if (weeks >= 1) key = `overdue-${weeks}`;
  }
  return key && !sent.includes(key) ? key : null;
}

const MESSAGES: Record<string, { title: string; body: string }> = {
  before: {
    title: "Rent due soon",
    body: "Invoice {number} for {amount} is due on {date}.",
  },
  due: {
    title: "Rent due today",
    body: "Invoice {number} for {amount} is due today.",
  },
  overdue: {
    title: "Rent still unpaid",
    body: "Invoice {number} for {amount} was due on {date} and is still unpaid.",
  },
};

export async function runInvoiceReminders(
  now: Date = new Date(),
): Promise<{ tenants: number; summaries: number }> {
  await connectToDatabase();
  const today = dayStart(now);
  const invoices = (await Invoice.find({
    status: { $in: [...OPEN_INVOICE_STATUSES] },
    deletedAt: null,
    dueDate: {
      $gte: new Date(today - (MAX_OVERDUE_REMINDERS * 7 + 6) * DAY_MS),
      $lt: new Date(today + 4 * DAY_MS),
    },
  })
    .select(
      "_id tenantId propertyId ownerId invoiceNumber amountDue amountPaid currency dueDate remindersSent",
    )
    .limit(5000)
    .lean()) as InvoiceRow[];

  let tenants = 0;
  for (const invoice of invoices) {
    const balance = MONEY(invoice.amountDue - (invoice.amountPaid ?? 0));
    if (balance <= 0) continue;
    const key = reminderFor(invoice.dueDate, now, invoice.remindersSent ?? []);
    if (!key) continue;
    const claimed = await Invoice.updateOne(
      { _id: invoice._id, remindersSent: { $ne: key } },
      { $addToSet: { remindersSent: key } },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) continue;
    const tenant = (await Tenant.findById(invoice.tenantId).select("userId").lean()) as {
      userId?: string;
    } | null;
    if (!tenant?.userId) continue;
    const message = MESSAGES[key.startsWith("overdue") ? "overdue" : key];
    const params = {
      number: invoice.invoiceNumber || "",
      amount: codeAmount(balance, invoice.currency),
      date: new Date(invoice.dueDate).toISOString().slice(0, 10),
    };
    let body = message.body;
    for (const [name, value] of Object.entries(params)) body = body.replace(`{${name}}`, value);
    await notifyUser(tenant.userId, {
      type: key.startsWith("overdue") ? "invoice:overdue" : "invoice:reminder",
      title: message.title,
      body,
      localize: (t) => ({ title: t(message.title), body: t(message.body, params) }),
      data: { eventId: `${String(invoice._id)}:reminder:${key}` },
      link: "/dashboard/tenant/payments",
      channels: ["in-app", "email"],
    });
    tenants += 1;
  }

  return { tenants, summaries: await sendOverdueSummaries(now) };
}

/** The owner and the property's manager: what is overdue, once a day. */
async function sendOverdueSummaries(now: Date): Promise<number> {
  const today = new Date(dayStart(now));
  const rows = (await Invoice.aggregate([
    {
      $match: {
        status: { $in: [...OPEN_INVOICE_STATUSES] },
        deletedAt: null,
        dueDate: { $lt: today },
      },
    },
    {
      $group: {
        _id: {
          ownerId: "$ownerId",
          propertyId: "$propertyId",
          currency: { $ifNull: ["$currency", "KES"] },
        },
        count: { $sum: 1 },
        due: { $sum: "$amountDue" },
        paid: { $sum: "$amountPaid" },
      },
    },
  ])) as
    | Array<{
        _id: { ownerId: string; propertyId: string; currency?: string };
        count: number;
        due?: number;
        paid?: number;
      }>
    | undefined;
  if (!rows?.length) return 0;

  const managers = (await ManagerAppointment.find({
    propertyId: { $in: [...new Set(rows.map((r) => r._id.propertyId))] },
    status: "active",
  })
    .select("propertyId managerUserId")
    .lean()) as Array<{ propertyId: string; managerUserId: string }>;
  const managerOf = new Map(managers.map((m) => [m.propertyId, m.managerUserId]));

  const totals = new Map<string, { count: number; owed: MoneyTotals }>();
  for (const row of rows) {
    const owed = MONEY((row.due ?? 0) - (row.paid ?? 0));
    if (owed <= 0) continue;
    const people = new Set([row._id.ownerId, managerOf.get(row._id.propertyId) ?? ""]);
    for (const userId of people) {
      if (!userId) continue;
      const total = totals.get(userId) ?? { count: 0, owed: {} };
      total.count += row.count;
      addTo(total.owed, owed, row._id.currency);
      totals.set(userId, total);
    }
  }

  const day = today.toISOString().slice(0, 10);
  let sent = 0;
  for (const [userId, total] of totals) {
    const params = { count: String(total.count), amount: codeTotals(total.owed) };
    const body = "Overdue invoices: {count}, {amount} unpaid in all.";
    await notifyUser(userId, {
      type: "invoice:overdue-summary",
      title: "Overdue rent today",
      body: body.replace("{count}", params.count).replace("{amount}", params.amount),
      localize: (t) => ({ title: t("Overdue rent today"), body: t(body, params) }),
      data: { eventId: `${userId}:overdue-summary:${day}` },
      link: "/dashboard/admin/accounting",
      channels: ["in-app", "email"],
    });
    sent += 1;
  }
  return sent;
}
