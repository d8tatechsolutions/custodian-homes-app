import { currencyFilter, currencyOf } from "@/lib/currency";
import { currentPeriod, OPEN_INVOICE_STATUSES, PERIOD_REGEX } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { billingFor } from "@/lib/property-billing";
import { isUploadedFileUrl } from "@/lib/upload-rules";
import { waterCharge } from "@/lib/water-charge";

export { waterCharge };

import { Invoice } from "@/models/Invoice";
import { Lease } from "@/models/Lease";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";
import { WaterReading } from "@/models/WaterReading";

/**
 * Metered water (client decision INV-7, 2026-12-03): the caretaker enters a
 * unit's meter reading for a month; it is charged at the property's water rate
 * (set by the owner) as a "water" line on the tenant's rent invoice for that
 * month, or on their next one if it is already paid or not made yet.
 *
 * A reading is claimed (recorded → billed) before the line is added, and put
 * back if the invoice could not take it, so it is never charged twice.
 */

export class WaterReadingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "WaterReadingError";
  }
}

interface ReadingRow {
  _id: unknown;
  unitId: string;
  tenantId: string;
  period: string;
  units: number;
  currency?: string;
  amount: number;
  status: string;
}

export async function recordReading(input: {
  unitId: string;
  period: string;
  currentReading: number;
  previousReading?: number;
  photo?: string;
  actorUserId: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  if (!PERIOD_REGEX.test(input.period)) throw new WaterReadingError("Choose the month", 400);
  if (input.period > currentPeriod(now)) {
    throw new WaterReadingError("A reading can't be for a future month", 400);
  }
  if (!(input.currentReading >= 0)) throw new WaterReadingError("Enter the meter reading", 400);
  if (input.photo && !isUploadedFileUrl(input.photo)) {
    throw new WaterReadingError("Upload the meter photo here", 400);
  }
  await connectToDatabase();
  const unit = (await Unit.findById(input.unitId).select("_id propertyId").lean()) as {
    _id: unknown;
    propertyId: string;
  } | null;
  if (!unit) throw new WaterReadingError("Unit not found", 404);
  const property = (await Property.findById(unit.propertyId)
    .select("_id ownerId billing currency")
    .lean()) as { _id: unknown; ownerId: string; billing?: unknown; currency?: string } | null;
  if (!property) throw new WaterReadingError("Property not found", 404);
  const rate = billingFor(property as never).waterRate;
  if (!(rate > 0)) {
    throw new WaterReadingError(
      "Water is not metered here. The owner sets a water rate in Billing settings first.",
      400,
    );
  }

  let previous = input.previousReading;
  if (previous === undefined) {
    const last = (await WaterReading.findOne({
      unitId: input.unitId,
      period: { $lt: input.period },
    })
      .sort({ period: -1 })
      .select("currentReading")
      .lean()) as { currentReading: number } | null;
    if (!last) {
      throw new WaterReadingError("Enter the previous reading for this unit's first month", 400);
    }
    previous = last.currentReading;
  }
  if (input.currentReading < previous) {
    throw new WaterReadingError("The reading is lower than the previous one", 400);
  }
  const { units, amount } = waterCharge(previous, input.currentReading, rate, property.currency);
  // Who pays: the tenant on the unit’s active lease (the lease is the record
  // of occupancy). A vacant unit’s water is recorded but never billed.
  const lease = (await Lease.findOne({ unitId: input.unitId, status: "active" })
    .select("tenantId")
    .lean()) as { tenantId?: string } | null;

  let created: ReadingRow;
  try {
    created = (await WaterReading.create({
      propertyId: String(unit.propertyId),
      ownerId: property.ownerId,
      unitId: input.unitId,
      tenantId: lease?.tenantId ? String(lease.tenantId) : "",
      period: input.period,
      previousReading: previous,
      currentReading: input.currentReading,
      units,
      rate,
      amount,
      currency: currencyOf(property.currency),
      photo: input.photo ?? "",
      enteredByUserId: input.actorUserId,
    })) as unknown as ReadingRow;
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new WaterReadingError("This unit already has a reading for that month", 409);
    }
    throw error;
  }

  // Charged at once when the tenant's invoice for that month (or a later
  // one) is still unpaid; otherwise on the next invoice made.
  if (created.tenantId && amount > 0) {
    const invoice = (await Invoice.findOne({
      unitId: input.unitId,
      tenantId: created.tenantId,
      period: { $gte: input.period },
      // Only a bill in the same currency can take the charge.
      ...currencyFilter(currencyOf(property.currency)),
      status: { $in: [...OPEN_INVOICE_STATUSES] },
      kind: { $in: ["rent", null] },
      deletedAt: null,
    })
      .sort({ period: 1 })
      .select("_id unitId tenantId period currency")
      .lean()) as {
      _id: unknown;
      unitId: string;
      tenantId: string;
      period: string;
      currency?: string;
    } | null;
    if (invoice) await attachWaterReadings(invoice);
  }
  return { id: String(created._id), units, amount, rate };
}

/**
 * Adds every reading still waiting for this unit and tenant (up to the
 * invoice's month) to an unpaid invoice as water lines. Each reading is
 * claimed first; if the invoice was paid or voided meanwhile, it is put back.
 */
export async function attachWaterReadings(invoice: {
  _id: unknown;
  unitId?: string;
  tenantId: string;
  period: string;
  currency?: string;
}): Promise<number> {
  if (!invoice.unitId) return 0;
  const waiting = (await WaterReading.find({
    unitId: invoice.unitId,
    tenantId: invoice.tenantId,
    status: "recorded",
    period: { $lte: invoice.period },
  })
    .select("_id unitId tenantId period units amount currency status")
    .sort({ period: 1 })
    .limit(12)
    .lean()) as ReadingRow[];
  let added = 0;
  for (const reading of waiting) {
    if (!(reading.amount > 0)) continue;
    if (currencyOf(reading.currency) !== currencyOf(invoice.currency)) continue;
    const claimed = await WaterReading.updateOne(
      { _id: reading._id, status: "recorded" },
      { $set: { status: "billed", invoiceId: String(invoice._id) } },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) continue;
    const result = await Invoice.updateOne(
      { _id: invoice._id, status: { $in: [...OPEN_INVOICE_STATUSES] } },
      {
        $push: { lines: { kind: "water", label: "Water", amount: reading.amount } },
        $inc: { amountDue: reading.amount },
      },
    );
    if ((result?.modifiedCount ?? 0) === 0) {
      await WaterReading.updateOne(
        { _id: reading._id, status: "billed", invoiceId: String(invoice._id) },
        { $set: { status: "recorded", invoiceId: "" } },
      );
      break;
    }
    added += 1;
  }
  return added;
}

/** A property's readings for a month, for the readings screen. */
export async function readingsFor(propertyId: string, period: string) {
  await connectToDatabase();
  const rows = (await WaterReading.find({ propertyId, period })
    .select("_id unitId period previousReading currentReading units rate amount status createdAt")
    .lean()) as Array<
    ReadingRow & { previousReading: number; currentReading: number; rate: number }
  >;
  return rows.map((r) => ({
    id: String(r._id),
    unitId: r.unitId,
    period: r.period,
    previousReading: r.previousReading,
    currentReading: r.currentReading,
    units: r.units,
    rate: r.rate,
    amount: r.amount,
    status: r.status,
  }));
}

/** Each unit's latest reading before `period`: the "previous" figure on the screen. */
export async function previousReadings(propertyId: string, period: string) {
  await connectToDatabase();
  const rows = (await WaterReading.aggregate([
    { $match: { propertyId, period: { $lt: period } } },
    { $sort: { period: -1 } },
    { $group: { _id: "$unitId", currentReading: { $first: "$currentReading" } } },
  ])) as Array<{ _id: string; currentReading: number }> | undefined;
  return Object.fromEntries((rows ?? []).map((r) => [r._id, r.currentReading]));
}
