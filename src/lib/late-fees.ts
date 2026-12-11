import { codeAmount, convertMoney, currencyOf, roundFor } from "@/lib/currency";
import { getRates } from "@/lib/fx-rates";
import type { LedgerActor } from "@/lib/invoice-payments";
import { OPEN_INVOICE_STATUSES } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { billingFor } from "@/lib/property-billing";
import { Invoice } from "@/models/Invoice";
import { Property } from "@/models/Property";
import { Tenant } from "@/models/Tenant";

/**
 * Late fees (client decision INV-4, 2026-12-03): each property may set a
 * percentage of the unpaid balance, capped, added once a rent invoice is a
 * set number of days overdue. Only invoices falling due after the fee was
 * turned on get one. The owner or property manager may waive it.
 *
 * The fee is a line on the invoice (`lines`, kind `late_fee`) and is part of
 * `amountDue`; it goes to the owner with the rent (never the service charge,
 * the manager's fee or broker commission, which use the rent part only).
 */

export class LateFeeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "LateFeeError";
  }
}

const DAY_MS = 86_400_000;
const MONEY = (value: number) => Math.round(value * 100) / 100;

/** The fee on an unpaid balance: the percentage, then the cap (0 = none). Pure. */
export function lateFeeFor(
  balance: number,
  rule: { percent: number; cap: number },
  currency?: string,
): number {
  if (!(balance > 0) || !(rule.percent > 0)) return 0;
  const fee = roundFor(currency, (balance * rule.percent) / 100);
  return rule.cap > 0 ? Math.min(fee, rule.cap) : fee;
}

interface InvoiceRow {
  _id: unknown;
  tenantId: string;
  invoiceNumber?: string;
  amountDue: number;
  amountPaid?: number;
  currency?: string;
  status: string;
  lines?: Array<{ kind: string; amount: number }>;
}

/**
 * Daily: adds the late fee to each overdue rent invoice of a property that
 * charges one. Claimed on the invoice (no late-fee line yet), so a second run
 * adds nothing.
 */
export async function applyLateFees(now: Date = new Date()): Promise<{ added: number }> {
  await connectToDatabase();
  const properties = (await Property.find({ "billing.lateFee.percent": { $gt: 0 } })
    .select("_id billing currency")
    .limit(2000)
    .lean()) as Array<{ _id: unknown; billing?: unknown; currency?: string }>;
  let added = 0;
  for (const property of properties) {
    const billing = billingFor(property as never);
    if (!(billing.lateFee.percent > 0) || !billing.lateFeeFrom) continue;
    const overdueBefore = new Date(now.getTime() - billing.lateFee.afterDays * DAY_MS);
    const invoices = (await Invoice.find({
      propertyId: String(property._id),
      status: { $in: [...OPEN_INVOICE_STATUSES] },
      kind: { $in: ["rent", null] },
      dueDate: { $lt: overdueBefore, $gte: new Date(billing.lateFeeFrom) },
      "lines.kind": { $ne: "late_fee" },
      deletedAt: null,
    })
      .select("_id tenantId invoiceNumber amountDue amountPaid currency status lines")
      .limit(500)
      .lean()) as InvoiceRow[];
    for (const invoice of invoices) {
      const balance = MONEY(invoice.amountDue - (invoice.amountPaid ?? 0));
      // A bill from before the property switched currency: the cap is moved to
      // the bill's. With no rate today it waits for the next run.
      let cap: number | null = billing.lateFee.cap;
      if (cap > 0 && currencyOf(invoice.currency) !== currencyOf(property.currency)) {
        const rates = (await getRates().catch(() => null))?.rates;
        cap = convertMoney(cap, property.currency, invoice.currency, rates);
        if (!cap) continue;
      }
      const fee = lateFeeFor(balance, { ...billing.lateFee, cap }, invoice.currency);
      if (fee <= 0) continue;
      const result = await Invoice.updateOne(
        {
          _id: invoice._id,
          status: { $in: [...OPEN_INVOICE_STATUSES] },
          "lines.kind": { $ne: "late_fee" },
        },
        {
          $push: { lines: { kind: "late_fee", label: "Late fee", amount: fee } },
          $inc: { amountDue: fee },
        },
      );
      if ((result?.modifiedCount ?? 0) === 0) continue;
      added += 1;
      await tellTenant(invoice, fee);
    }
  }
  return { added };
}

async function tellTenant(invoice: InvoiceRow, fee: number) {
  const tenant = (await Tenant.findById(invoice.tenantId).select("userId").lean()) as {
    userId?: string;
  } | null;
  if (!tenant?.userId) return;
  const params = {
    amount: codeAmount(fee, invoice.currency),
    number: invoice.invoiceNumber || "",
  };
  const message = "A late fee of {amount} was added to invoice {number}.";
  await notifyUser(tenant.userId, {
    type: "invoice:late-fee",
    title: "Late fee added",
    body: message.replace("{amount}", params.amount).replace("{number}", params.number),
    localize: (t) => ({ title: t("Late fee added"), body: t(message, params) }),
    data: { eventId: `${String(invoice._id)}:late-fee` },
    link: "/dashboard/tenant/payments",
    channels: ["in-app", "email"],
  });
}

/**
 * INV-4: the owner or property manager takes the late fee off an invoice.
 * Not once part of the fee has been paid (that would leave the tenant in
 * credit): record a credit instead.
 */
export async function waiveLateFee(input: {
  invoiceId: string;
  actor: LedgerActor;
}): Promise<{ waived: number }> {
  if (input.actor.role !== "admin" && input.actor.role !== "system-admin") {
    throw new LateFeeError("Only the owner or the property manager can waive a late fee", 403);
  }
  await connectToDatabase();
  const invoice = (await Invoice.findById(input.invoiceId)
    .select("_id amountDue amountPaid status lines")
    .lean()) as InvoiceRow | null;
  if (!invoice) throw new LateFeeError("Invoice not found", 404);
  const line = (invoice.lines ?? []).find((l) => l.kind === "late_fee");
  if (!line) throw new LateFeeError("This invoice has no late fee", 400);
  if (!(OPEN_INVOICE_STATUSES as readonly string[]).includes(invoice.status)) {
    throw new LateFeeError("Only an unpaid invoice's late fee can be waived", 409);
  }
  if ((invoice.amountPaid ?? 0) > MONEY(invoice.amountDue - line.amount)) {
    throw new LateFeeError(
      "Part of the late fee has been paid. Record a credit for the tenant instead.",
      409,
    );
  }
  const result = await Invoice.updateOne(
    {
      _id: invoice._id,
      status: { $in: [...OPEN_INVOICE_STATUSES] },
      amountDue: invoice.amountDue,
      // A payment since the read must not leave the tenant paying more than owed.
      amountPaid: { $lte: MONEY(invoice.amountDue - line.amount) },
      "lines.kind": "late_fee",
    },
    { $pull: { lines: { kind: "late_fee" } }, $inc: { amountDue: -line.amount } },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new LateFeeError("The invoice changed. Try again.", 409);
  }
  return { waived: line.amount };
}
