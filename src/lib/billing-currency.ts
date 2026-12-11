import { isValidObjectId } from "mongoose";
import { type CurrencyCode, currencyOf } from "@/lib/currency";
import { Lease } from "@/models/Lease";
import { Property } from "@/models/Property";

/**
 * The currency a new bill uses (client decision 2026-12-11): the lease's when
 * there is one, else the property's. Records made before currencies existed
 * read as KES, so older tenancies keep billing in KES.
 */
export async function billingCurrency(input: {
  leaseId?: string | null;
  propertyId?: string | null;
}): Promise<CurrencyCode> {
  if (input.leaseId && isValidObjectId(input.leaseId)) {
    const lease = (await Lease.findById(input.leaseId).select("currency").lean()) as {
      currency?: string;
    } | null;
    if (lease) return currencyOf(lease.currency);
  }
  if (input.propertyId && isValidObjectId(input.propertyId)) {
    const property = (await Property.findById(input.propertyId).select("currency").lean()) as {
      currency?: string;
    } | null;
    if (property) return currencyOf(property.currency);
  }
  return currencyOf(undefined);
}

/** Currencies of many properties at once (id → currency; missing ids are KES). */
export async function propertyCurrencies(
  propertyIds: string[],
): Promise<Map<string, CurrencyCode>> {
  const ids = [...new Set(propertyIds.filter((id) => id && isValidObjectId(id)))];
  const map = new Map<string, CurrencyCode>();
  if (!ids.length) return map;
  const rows = (await Property.find({ _id: { $in: ids } })
    .select("currency")
    .lean()) as Array<{ _id: unknown; currency?: string }>;
  for (const row of rows) map.set(String(row._id), currencyOf(row.currency));
  return map;
}
