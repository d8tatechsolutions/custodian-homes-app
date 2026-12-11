import { recordAudit } from "@/lib/audit-records";
import {
  billingCurrenciesFor,
  CURRENCY_INFO,
  type CurrencyCode,
  crossRate,
  currencyOf,
  roundTo,
} from "@/lib/currency";
import { inTransaction } from "@/lib/db-transaction";
import { getRates } from "@/lib/fx-rates";
import { Block } from "@/models/Block";
import { Lease } from "@/models/Lease";
import { Listing } from "@/models/Listing";
import { Property } from "@/models/Property";
import { ServiceFeeItem } from "@/models/ServiceFeeItem";
import { Unit } from "@/models/Unit";
import { UnitServiceFeeOverride } from "@/models/UnitServiceFeeOverride";
import { WaterReading } from "@/models/WaterReading";

/**
 * Switching a property's currency (client decision 2026-12-11: "an owner may
 * switch later; it applies from the next invoice").
 *
 * Every price setting on the property is converted at the current rate and
 * rounded to the new currency's usual precision: the advertised price, block
 * and floor rents, unit rents and service charges, service fees, the late-fee
 * cap and water rate, and the rent of running leases (with their rent
 * changes). Records of the past keep their own currency: issued invoices,
 * payments, credits and deposits. The owner confirms the rate they were shown;
 * if it moved more than 1% since, nothing changes and they look again.
 */

export class CurrencyChangeError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

/** Running leases. */
const RUNNING_LEASE = { status: "active" };
const RATE_TOLERANCE = 0.01;

export interface CurrencyQuote {
  from: CurrencyCode;
  to: CurrencyCode;
  /** 1 `from` = rate `to`. */
  rate: number;
  source: string;
  publishedAt: string;
}

export function allowedCurrencies(property: {
  country?: unknown;
  currency?: unknown;
}): CurrencyCode[] {
  return [...new Set([...billingCurrenciesFor(property.country), currencyOf(property.currency)])];
}

export async function quoteCurrencyChange(
  property: { country?: unknown; currency?: unknown },
  to: CurrencyCode,
): Promise<CurrencyQuote> {
  const from = currencyOf(property.currency);
  if (from === to) throw new CurrencyChangeError("The property already bills in this currency.");
  if (!allowedCurrencies(property).includes(to)) {
    throw new CurrencyChangeError("This property can bill in its country's currency or USD.");
  }
  const quote = await getRates();
  const rate = quote && !quote.stale ? crossRate(from, to, quote.rates) : null;
  if (!quote || !rate) {
    throw new CurrencyChangeError(
      "Exchange rates are not available right now. Try again later.",
      503,
    );
  }
  return { from, to, rate, source: quote.source, publishedAt: quote.publishedAt };
}

function converter(rate: number, to: CurrencyCode) {
  const decimals = CURRENCY_INFO[to].shown;
  return (value: unknown): number | null =>
    typeof value === "number" && Number.isFinite(value) ? roundTo(value * rate, decimals) : null;
}

type Priced = Record<string, unknown> & { rentOverride?: unknown };
interface PropertyPrices {
  country?: string;
  currency?: string;
  price?: number;
  billing?: { lateFee?: { cap?: number }; waterRate?: number };
  blocks?: Array<Priced & { floors?: Priced[] }>;
}
type RentChange = Record<string, unknown> & {
  status?: string;
  fromAmount?: unknown;
  toAmount?: unknown;
};

export async function changePropertyCurrency(input: {
  propertyId: string;
  to: CurrencyCode;
  /** The rate the person confirmed (1 old = rate new). */
  confirmedRate: number;
  actor: { userId: string; role: string };
}): Promise<CurrencyQuote & { units: number; leases: number }> {
  const property = (await Property.findById(input.propertyId).lean()) as PropertyPrices | null;
  if (!property) throw new CurrencyChangeError("Property not found", 404);
  const quote = await quoteCurrencyChange(property, input.to);
  if (
    !(input.confirmedRate > 0) ||
    Math.abs(quote.rate - input.confirmedRate) / quote.rate > RATE_TOLERANCE
  ) {
    throw new CurrencyChangeError(
      "The exchange rate has changed since you looked. Check the new rate and confirm again.",
      409,
    );
  }
  const c = converter(quote.rate, input.to);
  const id = input.propertyId;

  // The property: price, rent overrides on blocks and floors, billing amounts.
  const blocks = (property.blocks ?? []).map((block) => ({
    ...block,
    rentOverride: c(block.rentOverride),
    floors: (block.floors ?? []).map((floor) => ({
      ...floor,
      rentOverride: c(floor.rentOverride),
    })),
  }));
  // All or nothing: a half-converted property would bill wrong amounts.
  const changed = await inTransaction(async (session) => {
    const claimed = await Property.updateOne(
      // Only while it still bills in the old currency: pressing twice converts once.
      { _id: id, currency: quote.from === "KES" ? { $in: ["KES", null] } : quote.from },
      {
        $set: {
          currency: input.to,
          price: c(property.price) ?? 0,
          blocks,
          "billing.lateFee.cap": c(property.billing?.lateFee?.cap) ?? 0,
          "billing.waterRate": c(property.billing?.waterRate) ?? 0,
        },
      },
      { session },
    );
    if ((claimed?.modifiedCount ?? 0) === 0) {
      throw new CurrencyChangeError("The property already bills in this currency.", 409);
    }

    const blockRows = (await Block.find({ propertyId: id, rentOverride: { $ne: null } })
      .select("rentOverride")
      .session(session)
      .lean()) as Array<{ _id: unknown; rentOverride: number }>;
    if (blockRows.length) {
      await Block.bulkWrite(
        blockRows.map((b) => ({
          updateOne: {
            filter: { _id: b._id },
            update: { $set: { rentOverride: c(b.rentOverride) } },
          },
        })),
        { session },
      );
    }

    const units = (await Unit.find({ propertyId: id })
      .select("rent serviceCharge")
      .session(session)
      .lean()) as Array<{
      _id: unknown;
      rent?: number | null;
      serviceCharge?: number | null;
    }>;
    if (units.length) {
      await Unit.bulkWrite(
        units.map((u) => ({
          updateOne: {
            filter: { _id: u._id },
            update: { $set: { rent: c(u.rent), serviceCharge: c(u.serviceCharge) ?? 0 } },
          },
        })),
        { session },
      );
    }

    const fees = (await ServiceFeeItem.find({ propertyId: id })
      .select("amount")
      .session(session)
      .lean()) as Array<{
      _id: unknown;
      amount: number;
    }>;
    if (fees.length) {
      await ServiceFeeItem.bulkWrite(
        fees.map((f) => ({
          updateOne: { filter: { _id: f._id }, update: { $set: { amount: c(f.amount) ?? 0 } } },
        })),
        { session },
      );
    }
    const overrides = (await UnitServiceFeeOverride.find({ propertyId: id, amount: { $ne: null } })
      .select("amount")
      .session(session)
      .lean()) as Array<{ _id: unknown; amount: number }>;
    if (overrides.length) {
      await UnitServiceFeeOverride.bulkWrite(
        overrides.map((o) => ({
          updateOne: { filter: { _id: o._id }, update: { $set: { amount: c(o.amount) } } },
        })),
        { session },
      );
    }

    // Water already read but not billed yet goes on a bill in the new currency.
    const readings = (await WaterReading.find({ propertyId: id, status: "recorded" })
      .select("amount rate")
      .session(session)
      .lean()) as Array<{ _id: unknown; amount: number; rate: number }>;
    if (readings.length) {
      await WaterReading.bulkWrite(
        readings.map((w) => ({
          updateOne: {
            filter: { _id: w._id },
            update: {
              $set: { amount: c(w.amount) ?? 0, rate: c(w.rate) ?? 0, currency: input.to },
            },
          },
        })),
        { session },
      );
    }

    // Homes advertised for rent on the property.
    const listings = (await Listing.find({ propertyId: id })
      .select("askingRent serviceCharge")
      .session(session)
      .lean()) as Array<{ _id: unknown; askingRent: number; serviceCharge?: number }>;
    if (listings.length) {
      await Listing.bulkWrite(
        listings.map((l) => ({
          updateOne: {
            filter: { _id: l._id },
            update: {
              $set: {
                askingRent: c(l.askingRent) ?? l.askingRent,
                serviceCharge: c(l.serviceCharge) ?? 0,
              },
            },
          },
        })),
        { session },
      );
    }

    // Running leases bill in the new currency from their next invoice.
    const leases = (await Lease.find({ propertyId: id, ...RUNNING_LEASE })
      .select("rentAmount rentChanges currency")
      .session(session)
      .lean()) as Array<{
      _id: unknown;
      rentAmount: number;
      currency?: string;
      rentChanges?: RentChange[];
    }>;
    const toConvert = leases.filter((l) => currencyOf(l.currency) === quote.from);
    if (toConvert.length) {
      await Lease.bulkWrite(
        toConvert.map((l) => ({
          updateOne: {
            filter: { _id: l._id },
            update: {
              $set: {
                currency: input.to,
                rentAmount: c(l.rentAmount) ?? 0,
                // All of them: a change that already started is still what
                // the rent is read from (`rentForPeriod`).
                rentChanges: (l.rentChanges ?? []).map((change) => ({
                  ...change,
                  fromAmount: c(change.fromAmount) ?? 0,
                  toAmount: c(change.toAmount) ?? 0,
                })),
              },
            },
          },
        })),
        { session },
      );
    }

    return { units: units.length, leases: toConvert.length };
  });

  await recordAudit({
    actor: input.actor,
    action: "property.currency_changed",
    entityType: "property",
    entityId: id,
    before: { currency: quote.from },
    after: {
      currency: input.to,
      rate: quote.rate,
      source: quote.source,
      publishedAt: quote.publishedAt,
      ...changed,
    },
  });
  return { ...quote, ...changed };
}
