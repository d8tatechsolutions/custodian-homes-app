import { becomeTenant } from "@/lib/account-role";
import { allocateUnit } from "@/lib/allocation";
import { buildRentLookup, resolveUnitRent } from "@/lib/amounts";
import { billingFieldsFromAccount, resolveBillingAccountForLease } from "@/lib/billing-accounts";
import { billingCurrency } from "@/lib/billing-currency";
import { inCurrency } from "@/lib/currency";
import { buildInvoiceForLease } from "@/lib/invoice-generation";
import { nextInvoiceNumber } from "@/lib/invoice-numbering";
import { currentPeriod } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { billingFor } from "@/lib/property-billing";
import { loadServiceFeeForUnit } from "@/lib/service-fees";
import { Application } from "@/models/Application";
import { Deposit } from "@/models/Deposit";
import { Invoice } from "@/models/Invoice";
import { Lease } from "@/models/Lease";
import { Listing } from "@/models/Listing";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

/**
 * Moving in after approval (client decisions TEN-1 and DEP-1, 2026-12-03).
 * Approving an application for a unit no longer moves the applicant in at
 * once: the unit is held for them for 7 days and a move-in invoice is issued
 * for the deposit (the listed deposit months) and the first month. When that
 * invoice is fully paid, by any means, they move in: the unit is occupied, the
 * lease starts, the deposit is held, and a member becomes a tenant.
 */

export class MoveInError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "MoveInError";
  }
}

export const HOLD_DAYS = 7;
const DAY_MS = 86_400_000;
const MONEY = (value: number) => Math.round(value * 100) / 100;

function isDuplicate(error: unknown) {
  return Boolean(error && typeof error === "object" && (error as { code?: number }).code === 11000);
}

/** The deposit for a unit: its live listing's deposit months, else the property's. */
async function depositMonthsFor(unitId: string, property: { billing?: unknown }): Promise<number> {
  const listing = (await Listing.findOne({
    unitId,
    state: { $in: ["active", "paused"] },
    deletedAt: null,
  })
    .select("depositMonths")
    .lean()) as { depositMonths?: number } | null;
  if (listing && typeof listing.depositMonths === "number") return listing.depositMonths;
  return billingFor(property as never).depositMonths;
}

/**
 * Holds the unit and issues the move-in invoice. Called when an application
 * with a unit is approved; the tenant record already exists.
 */
export async function startMoveIn(input: {
  application: {
    _id: unknown;
    unitId: string;
    propertyId: string;
    ownerId: string;
    applicantUserId: string;
  };
  tenantId: string;
  now?: Date;
}): Promise<{ invoiceId: string; amountDue: number; reservedUntil: Date }> {
  await connectToDatabase();
  const now = input.now ?? new Date();
  const { application } = input;
  const unit = (await Unit.findOne({ _id: application.unitId, deletedAt: null }).lean()) as {
    _id: unknown;
    status: string;
    rent?: number | null;
    floorId?: string;
    blockId?: string;
    propertyId: string;
    reservedForUserId?: string;
    reservedUntil?: Date | null;
  } | null;
  if (!unit || String(unit.propertyId) !== application.propertyId) {
    throw new MoveInError("Unit not found", 404);
  }
  if (unit.status !== "available") throw new MoveInError("That unit is no longer vacant", 409);

  // Hold the unit for this applicant (unless someone else holds it today).
  const reservedUntil = new Date(now.getTime() + HOLD_DAYS * DAY_MS);
  const held = await Unit.updateOne(
    {
      _id: application.unitId,
      status: "available",
      deletedAt: null,
      $or: [
        { reservedForUserId: { $in: ["", null, application.applicantUserId] } },
        { reservedUntil: { $lt: now } },
        { reservedUntil: null },
      ],
    },
    { $set: { reservedForUserId: application.applicantUserId, reservedUntil } },
  );
  if ((held?.modifiedCount ?? 0) === 0 && (held?.matchedCount ?? 0) === 0) {
    throw new MoveInError("That unit is held for someone else at the moment", 409);
  }

  const property = (await Property.findById(application.propertyId)
    .select("price blocks billing layoutRents")
    .lean()) as { _id: unknown; price?: number; blocks?: never[]; billing?: unknown } | null;
  if (!property) throw new MoveInError("Property not found", 404);
  const rent = resolveUnitRent(unit as never, buildRentLookup([property as never]));
  const months = await depositMonthsFor(application.unitId, property);
  const depositAmount = MONEY(rent * months);
  const period = currentPeriod(now);
  // Rent and deposit are in the property's currency (client decision 2026-12-11).
  const currency = await billingCurrency({ propertyId: application.propertyId });
  const draft = buildInvoiceForLease(
    {
      tenantId: input.tenantId,
      propertyId: application.propertyId,
      ownerId: application.ownerId,
      unitId: application.unitId,
      rentAmount: rent,
      currency,
      frequency: "monthly",
      startDate: now,
    },
    period,
    now,
    await loadServiceFeeForUnit(application.unitId),
  );
  const billing = billingFieldsFromAccount(
    await resolveBillingAccountForLease({
      unitId: application.unitId,
      ownerId: application.ownerId,
    }),
  );

  let created: { _id: unknown; amountDue: number } | null = null;
  for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
    const invoiceNumber = await nextInvoiceNumber(application.ownerId, period, {
      billingAccountId: billing?.billingAccountId,
    });
    try {
      created = (await Invoice.create({
        ...draft,
        ...(billing ?? {}),
        leaseId: "",
        invoiceNumber,
        kind: "move_in",
        applicationId: String(application._id),
        depositAmount,
        amountDue: MONEY(draft.amountDue + depositAmount),
        dueDate: reservedUntil,
        issuedAt: now,
        status: "pending",
      })) as { _id: unknown; amountDue: number };
    } catch (error) {
      if (!isDuplicate(error)) throw error;
    }
  }
  if (!created) throw new MoveInError("Could not reserve a unique invoice number", 409);

  await Application.updateOne(
    { _id: application._id },
    {
      $set: {
        "moveIn.status": "awaiting_payment",
        "moveIn.invoiceId": String(created._id),
        "moveIn.reservedUntil": reservedUntil,
      },
    },
  );
  await Deposit.create({
    tenantId: input.tenantId,
    propertyId: application.propertyId,
    unitId: application.unitId,
    ownerId: application.ownerId,
    applicationId: String(application._id),
    invoiceId: String(created._id),
    amount: depositAmount,
    currency,
    status: "billed",
  }).catch((error: unknown) => {
    if (!isDuplicate(error)) throw error;
  });

  const amount = created.amountDue.toLocaleString("en-KE");
  const until = reservedUntil.toISOString().slice(0, 10);
  // Members and tenants pay from their own dashboard.
  const applicant = (await User.findById(application.applicantUserId).select("role").lean()) as {
    role?: string;
  } | null;
  const payLink =
    applicant?.role === "tenant" ? "/dashboard/tenant/payments" : "/dashboard/member/payments";
  await notifyUser(application.applicantUserId, {
    type: "application:moving-in",
    title: "Application approved",
    body: `Your application was approved. Pay ${currency} ${amount} (deposit and first month) by ${until} to move in; the home is held for you until then.`,
    localize: (t) => ({
      title: t("Application approved"),
      body: inCurrency(
        t(
          "Your application was approved. Pay KES {amount} (deposit and first month) by {date} to move in; the home is held for you until then.",
          { amount, date: until },
        ),
        currency,
      ),
    }),
    data: { eventId: `${String(application._id)}:move-in` },
    link: payLink,
    channels: ["in-app", "email"],
  });
  return { invoiceId: String(created._id), amountDue: created.amountDue, reservedUntil };
}

/**
 * The move-in invoice is fully paid: move the tenant in. Idempotent: a second
 * call finds the application already moved in and does nothing.
 */
export async function completeMoveIn(invoice: {
  _id: unknown;
  applicationId?: string;
  tenantId: string;
  unitId?: string;
  ownerId: string;
  rentAmount?: number;
  depositAmount?: number;
}): Promise<boolean> {
  if (!invoice.applicationId || !invoice.unitId) return false;
  await connectToDatabase();
  // Claim the move so two settlements can't both run it.
  const claimed = (await Application.findOneAndUpdate(
    { _id: invoice.applicationId, "moveIn.status": "awaiting_payment" },
    { $set: { "moveIn.status": "moved_in", "moveIn.movedInAt": new Date() } },
    { returnDocument: "after" },
  ).lean()) as { _id: unknown; applicantUserId: string; propertyId: string } | null;
  if (!claimed) return false;

  try {
    await allocateUnit({
      tenantId: invoice.tenantId,
      unitId: invoice.unitId,
      applicationId: invoice.applicationId,
      rentAmount: invoice.rentAmount,
      startDate: new Date(),
    });
  } catch (error) {
    // Put the application back so staff can see it still needs moving in.
    await Application.updateOne(
      { _id: invoice.applicationId },
      { $set: { "moveIn.status": "awaiting_payment", "moveIn.movedInAt": null } },
    );
    await notifyUser(invoice.ownerId, {
      type: "application:moving-in",
      title: "Move-in needs you",
      body: "A move-in invoice was paid but the unit could not be occupied. Please check the unit on the Applications page.",
      localize: (t) => ({
        title: t("Move-in needs you"),
        body: t(
          "A move-in invoice was paid but the unit could not be occupied. Please check the unit on the Applications page.",
        ),
      }),
      data: { eventId: `${invoice.applicationId}:move-in-failed` },
      channels: ["in-app", "email"],
    });
    throw error;
  }

  // The first month is this invoice: tie it to the lease so the month is not billed twice.
  const lease = (await Lease.findOne({ tenantId: invoice.tenantId, status: "active" })
    .select("_id")
    .lean()) as { _id: unknown } | null;
  if (lease) {
    // The first month is the month they moved in, even if they paid later.
    await Invoice.updateOne(
      { _id: invoice._id },
      { $set: { leaseId: String(lease._id), period: currentPeriod() } },
    ).catch((error: unknown) =>
      console.error("[move-in] could not tie the invoice to the lease", error),
    );
  }
  await Unit.updateOne(
    { _id: invoice.unitId, reservedForUserId: claimed.applicantUserId },
    { $set: { reservedForUserId: "", reservedUntil: null } },
  );
  await Deposit.updateOne(
    { invoiceId: String(invoice._id) },
    {
      $set: {
        status: "held",
        paidAmount: invoice.depositAmount ?? 0,
        paidAt: new Date(),
        ...(lease ? { leaseId: String(lease._id) } : {}),
      },
    },
  );
  await becomeTenant(claimed.applicantUserId);
  await notifyUser(claimed.applicantUserId, {
    type: "application:moving-in",
    title: "Welcome home",
    body: "Your payment is in and the home is yours. Your lease has started.",
    localize: (t) => ({
      title: t("Welcome home"),
      body: t("Your payment is in and the home is yours. Your lease has started."),
    }),
    data: { eventId: `${invoice.applicationId}:moved-in` },
    link: "/dashboard/tenant/home",
    channels: ["in-app", "email"],
  });
  return true;
}

/**
 * The owner or manager lets an approved applicant go before they paid: the
 * hold ends and the move-in invoice is voided (only if nothing was paid on it).
 */
export async function cancelMoveIn(input: {
  applicationId: string;
  reason: string;
}): Promise<void> {
  await connectToDatabase();
  const application = (await Application.findOne({
    _id: input.applicationId,
    "moveIn.status": "awaiting_payment",
  }).lean()) as {
    _id: unknown;
    unitId: string;
    applicantUserId: string;
    moveIn?: { invoiceId?: string };
  } | null;
  if (!application) throw new MoveInError("This applicant is not waiting to move in", 409);
  const invoiceId = application.moveIn?.invoiceId ?? "";
  const invoice = (await Invoice.findById(invoiceId).select("amountPaid status").lean()) as {
    amountPaid?: number;
    status?: string;
  } | null;
  if (invoice && (invoice.amountPaid ?? 0) > 0) {
    throw new MoveInError(
      "Money was paid on the move-in invoice. Reverse or refund it before cancelling.",
      409,
    );
  }
  const claimed = await Application.updateOne(
    { _id: application._id, "moveIn.status": "awaiting_payment" },
    { $set: { "moveIn.status": "cancelled", decisionNote: input.reason } },
  );
  if ((claimed?.modifiedCount ?? 0) === 0)
    throw new MoveInError("This applicant is not waiting to move in", 409);
  if (invoice && invoice.status !== "void") {
    await Invoice.updateOne(
      { _id: invoiceId, amountPaid: 0 },
      { $set: { status: "void", notes: `Move-in cancelled: ${input.reason}` } },
    );
  }
  await Deposit.updateOne(
    { invoiceId, status: "billed" },
    { $set: { status: "settled", settledAt: new Date() } },
  );
  await Unit.updateOne(
    { _id: application.unitId, reservedForUserId: application.applicantUserId },
    { $set: { reservedForUserId: "", reservedUntil: null } },
  );
  await notifyUser(application.applicantUserId, {
    type: "application:moving-in",
    title: "Move-in cancelled",
    body: input.reason,
    localize: (t) => ({ title: t("Move-in cancelled"), body: input.reason }),
    data: { eventId: `${String(application._id)}:move-in-cancelled` },
    channels: ["in-app", "email"],
  });
}

/**
 * Daily: an approved applicant who has not paid by the end of the hold. The
 * owner (and the manager, if any) is told once, to wait longer or cancel; the
 * hold is never ended without them.
 */
export async function remindUnpaidMoveIns(now: Date): Promise<{ reminded: number }> {
  await connectToDatabase();
  const rows = (await Application.find({
    "moveIn.status": "awaiting_payment",
    "moveIn.reservedUntil": { $lt: now },
  })
    .select("_id ownerId propertyId applicantName")
    .limit(500)
    .lean()) as { _id: unknown; ownerId: string; propertyId: string; applicantName: string }[];
  const { ManagerAppointment } = await import("@/models/ManagerAppointment");
  let reminded = 0;
  for (const row of rows) {
    const manager = (await ManagerAppointment.findOne({
      propertyId: row.propertyId,
      status: "active",
    })
      .select("managerUserId")
      .lean()) as { managerUserId?: string } | null;
    for (const recipient of new Set([row.ownerId, manager?.managerUserId ?? ""].filter(Boolean))) {
      await notifyUser(recipient, {
        type: "application:moving-in",
        title: "Move-in not paid yet",
        body: `${row.applicantName} has not paid the move-in invoice and the hold has ended. Wait longer or cancel the move-in on the Applications page.`,
        localize: (t) => ({
          title: t("Move-in not paid yet"),
          body: t(
            "{name} has not paid the move-in invoice and the hold has ended. Wait longer or cancel the move-in on the Applications page.",
            { name: row.applicantName },
          ),
        }),
        // Once per application.
        data: { eventId: `${String(row._id)}:hold-ended` },
        channels: ["in-app", "email"],
      });
    }
    reminded += 1;
  }
  return { reminded };
}
