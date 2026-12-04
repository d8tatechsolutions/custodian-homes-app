import { invoiceHasPayments, type LedgerActor } from "@/lib/invoice-payments";
import { OPEN_INVOICE_STATUSES } from "@/lib/invoicing";
import { activeAppointmentFor } from "@/lib/manager-appointments";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { Invoice } from "@/models/Invoice";
import { Tenant } from "@/models/Tenant";

/**
 * Disputing a repair charge (client decision TSK-2, 2026-12-03): the tenant
 * sees why they are charged and the photos, and may dispute it within 7 days
 * of it being issued. The owner or property manager then keeps the charge or
 * drops it (the invoice is voided; not once anything was paid on it).
 */

export class ChargeDisputeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ChargeDisputeError";
  }
}

interface ChargeInvoice {
  _id: unknown;
  tenantId: string;
  propertyId: string;
  ownerId: string;
  invoiceNumber?: string;
  status: string;
  kind?: string;
  charge?: {
    disputeUntil?: Date | null;
    dispute?: { status: string } | null;
  } | null;
}

async function load(id: string): Promise<ChargeInvoice> {
  await connectToDatabase();
  const invoice = (await Invoice.findOne({ _id: id, deletedAt: null })
    .select("_id tenantId propertyId ownerId invoiceNumber status kind charge")
    .lean()) as ChargeInvoice | null;
  if (!invoice || invoice.kind !== "charge" || !invoice.charge) {
    throw new ChargeDisputeError("Invoice not found", 404);
  }
  return invoice;
}

export async function disputeCharge(input: {
  invoiceId: string;
  tenantIds: string[];
  reason: string;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  const invoice = await load(input.invoiceId);
  if (!input.tenantIds.includes(String(invoice.tenantId))) {
    throw new ChargeDisputeError("Invoice not found", 404);
  }
  if (!(OPEN_INVOICE_STATUSES as readonly string[]).includes(invoice.status)) {
    throw new ChargeDisputeError("Only an unpaid charge can be disputed", 409);
  }
  const until = invoice.charge?.disputeUntil ? new Date(invoice.charge.disputeUntil) : null;
  if (!until || until.getTime() < now.getTime()) {
    throw new ChargeDisputeError("The 7 days to dispute this charge have passed", 409);
  }
  const result = await Invoice.updateOne(
    { _id: invoice._id, "charge.dispute": null },
    {
      $set: {
        "charge.dispute": { status: "open", reason: input.reason.trim(), at: now, note: "" },
      },
    },
  );
  if ((result?.modifiedCount ?? 0) === 0) {
    throw new ChargeDisputeError("This charge was already disputed", 409);
  }
  const manager = await activeAppointmentFor(invoice.propertyId);
  const people = [...new Set([invoice.ownerId, manager?.managerUserId ?? ""].filter(Boolean))];
  const params = { number: invoice.invoiceNumber ?? "" };
  const body = "The tenant disputes the repair charge on invoice {number}.";
  for (const userId of people) {
    await notifyUser(userId, {
      type: "invoice:charge-dispute",
      title: "Charge disputed",
      body: body.replace("{number}", params.number),
      localize: (t) => ({ title: t("Charge disputed"), body: t(body, params) }),
      data: { eventId: `${input.invoiceId}:dispute` },
      link: "/dashboard/admin/accounting",
      channels: ["in-app", "email"],
    });
  }
}

/** The owner side decides: "keep" the charge, or "drop" it (voids the invoice). */
export async function decideChargeDispute(input: {
  invoiceId: string;
  actor: LedgerActor;
  decision: "keep" | "drop";
  note?: string;
}): Promise<void> {
  if (input.actor.role !== "admin" && input.actor.role !== "system-admin") {
    throw new ChargeDisputeError("Only the owner or the property manager can decide", 403);
  }
  const invoice = await load(input.invoiceId);
  if (invoice.charge?.dispute?.status !== "open") {
    throw new ChargeDisputeError("No dispute is waiting on this charge", 409);
  }
  const now = new Date();
  const decided = {
    "charge.dispute.status": input.decision === "drop" ? "upheld" : "dropped",
    "charge.dispute.decidedBy": input.actor.userId,
    "charge.dispute.decidedAt": now,
    "charge.dispute.note": (input.note ?? "").trim().slice(0, 1000),
  };
  if (input.decision === "drop") {
    // PAY-7: never void once anything has been paid on it.
    if (await invoiceHasPayments({ _id: invoice._id, amountPaid: 0 })) {
      throw new ChargeDisputeError(
        "Something was paid on this invoice. Record a credit for the tenant instead.",
        409,
      );
    }
    const result = await Invoice.updateOne(
      {
        _id: invoice._id,
        "charge.dispute.status": "open",
        status: { $in: [...OPEN_INVOICE_STATUSES] },
        amountPaid: 0,
      },
      { $set: { ...decided, status: "void" } },
    );
    if ((result?.modifiedCount ?? 0) === 0) {
      throw new ChargeDisputeError("The invoice changed. Try again.", 409);
    }
  } else {
    const result = await Invoice.updateOne(
      { _id: invoice._id, "charge.dispute.status": "open" },
      { $set: decided },
    );
    if ((result?.modifiedCount ?? 0) === 0) {
      throw new ChargeDisputeError("The invoice changed. Try again.", 409);
    }
  }
  const tenant = (await Tenant.findById(invoice.tenantId).select("userId").lean()) as {
    userId?: string;
  } | null;
  if (tenant?.userId) {
    const params = { number: invoice.invoiceNumber ?? "" };
    const body =
      input.decision === "drop"
        ? "Your dispute was accepted: the charge on invoice {number} is cancelled."
        : "Your dispute was looked at: the charge on invoice {number} stays.";
    await notifyUser(tenant.userId, {
      type: "invoice:charge-dispute",
      title: "Dispute answered",
      body: body.replace("{number}", params.number),
      localize: (t) => ({ title: t("Dispute answered"), body: t(body, params) }),
      data: { eventId: `${input.invoiceId}:dispute-decided` },
      link: "/dashboard/tenant/payments",
      channels: ["in-app", "email"],
    });
  }
}
