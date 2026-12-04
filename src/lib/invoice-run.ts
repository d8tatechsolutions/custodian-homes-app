import { billingFieldsFromAccount, loadBillingAccountLookup } from "@/lib/billing-accounts";
import { generateForPeriod, type InvoiceDraft, type RentTerms } from "@/lib/invoice-generation";
import { reserveInvoiceNumbers } from "@/lib/invoice-numbering";
import { applyCreditToInvoice } from "@/lib/invoice-payments";
import { currentPeriod, OPEN_INVOICE_STATUSES } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { DAY_IN_MS, notifyLeaseExpiry } from "@/lib/notifications";
import { billingFor } from "@/lib/property-billing";
import { loadServiceFeesForUnits, type UnitServiceFee } from "@/lib/service-fees";
import { attachWaterReadings } from "@/lib/water-readings";
import { Invoice } from "@/models/Invoice";
import { Lease } from "@/models/Lease";
import { Property } from "@/models/Property";
import { Tenant } from "@/models/Tenant";

/**
 * Makes and issues the month's rent invoices for the leases matching
 * `leaseFilter`. Used by "Generate month" (scoped to what the person may
 * bill) and by the daily automatic run (INV-3, all active leases).
 *
 * Safe to run again: a lease-month that already has an issued invoice is
 * skipped, and the unique (leaseId, period) index stops a concurrent run.
 * Each new invoice carries the property's due day and part-month rule (INV-1,
 * INV-2), shows what was still unpaid from earlier months (INV-6), and uses
 * the tenant's credit (PAY-8).
 */
export async function generateInvoices(input: {
  leaseFilter: Record<string, unknown>;
  period: string;
  now: Date;
}): Promise<{ created: number; skipped: number; createdIds: string[] }> {
  const { period, now } = input;
  await connectToDatabase();

  const leases = await Lease.find({ status: "active", ...input.leaseFilter }).lean();
  const leaseIds = leases.map((lease) => String(lease._id));
  // Only issued invoices count: a number-less draft is a template and must not
  // stop the real invoice for that lease-month from being generated.
  const existing = await Invoice.find({
    leaseId: { $in: leaseIds },
    period,
    invoiceNumber: { $gt: "" },
  })
    .select("leaseId")
    .lean();

  // Batch-resolve each lease's itemized service fee so generated invoices
  // carry the rent / service-fee snapshot without an N+1 query per lease.
  const unitIds = [...new Set(leases.map((l) => l.unitId).filter(Boolean))] as string[];
  const serviceFeeByUnitId = await loadServiceFeesForUnits(unitIds);
  const unitChargeByLeaseId = new Map<string, UnitServiceFee>();
  for (const lease of leases) {
    const fee = lease.unitId ? serviceFeeByUnitId.get(String(lease.unitId)) : undefined;
    if (fee) unitChargeByLeaseId.set(String(lease._id), fee);
  }

  // Lazy lease-expiry seam: notify owners, their caretakers and the tenant
  // when a lease ends within the next 30 days. Dedupe keeps repeat generations
  // from re-firing within a lease's lifetime. Notifications fan out per lease,
  // so run them with bounded concurrency instead of serial awaits.
  const expiring = leases.filter(
    (lease) =>
      lease.endDate &&
      lease.endDate.getTime() >= now.getTime() &&
      lease.endDate.getTime() <= now.getTime() + 30 * DAY_IN_MS,
  );
  const NOTIFY_CONCURRENCY = 10;
  for (let i = 0; i < expiring.length; i += NOTIFY_CONCURRENCY) {
    await Promise.all(
      expiring.slice(i, i + NOTIFY_CONCURRENCY).map(async (lease) => {
        const daysUntil = Math.max(
          0,
          Math.ceil((lease.endDate.getTime() - now.getTime()) / DAY_IN_MS),
        );
        await notifyLeaseExpiry(lease, daysUntil);
      }),
    );
  }

  // Short-circuit: every active lease already has an invoice for this period.
  const existingIds = new Set(existing.map((invoice) => invoice.leaseId));
  if (leaseIds.every((id) => existingIds.has(id))) {
    return { created: 0, skipped: leaseIds.length, createdIds: [] };
  }

  const tenantIds = [...new Set(leases.map((lease) => String(lease.tenantId)))];
  const tenants =
    tenantIds.length > 0
      ? await Tenant.find({ _id: { $in: tenantIds } })
          .select("_id type")
          .lean()
      : [];
  const tenantTypeById = new Map<string, "residential" | "commercial" | "owning">();
  for (const tenant of tenants as Array<{
    _id: unknown;
    type?: "residential" | "commercial" | "owning";
  }>) {
    tenantTypeById.set(String(tenant._id), tenant.type ?? "residential");
  }
  const leasesWithTenantType = leases.map((lease) => ({
    ...lease,
    tenantType: tenantTypeById.get(String(lease.tenantId)) ?? "residential",
  }));

  // INV-1, INV-2: each property's due day and part-month rule.
  const propertyIds = [...new Set(leases.map((lease) => String(lease.propertyId)))];
  const properties = (await Property.find({ _id: { $in: propertyIds } })
    .select("_id billing")
    .lean()) as Array<{ _id: unknown; billing?: unknown }>;
  const termsByPropertyId = new Map<string, RentTerms>();
  for (const property of properties) {
    const billing = billingFor(property as never);
    termsByPropertyId.set(String(property._id), {
      dueDay: billing.dueDay,
      prorate: billing.prorate,
    });
  }

  const { toCreate, skipped } = generateForPeriod({
    leases: leasesWithTenantType,
    existing,
    period,
    now,
    unitChargeByLeaseId,
    termsByPropertyId,
  });

  // INV-6: what each tenant still owed from earlier months, shown on the new
  // invoice. Those invoices stay open; nothing is counted twice.
  const owedBefore = await earlierBalances(
    [...new Set(toCreate.map((draft) => draft.tenantId))],
    period,
  );
  for (const draft of toCreate) {
    draft.broughtForward = owedBefore.get(draft.tenantId) ?? 0;
    // INV-9: emailed to the tenant with its PDF.
    draft.emailQueued = true;
  }

  const billingLookup = await loadBillingAccountLookup({
    unitIds,
    billingAccountIds: leases.map((lease) => lease.billingAccountId),
    ownerIds: leases.map((lease) => lease.ownerId),
  });

  // Apply each draft's billing-account snapshot fields.
  for (const draft of toCreate) {
    const account =
      (draft.billingAccountId
        ? billingLookup.byAccountId.get(draft.billingAccountId)
        : undefined) ??
      billingLookup.byUnitId.get(draft.unitId ?? "") ??
      billingLookup.byOwnerId.get(draft.ownerId);
    const billingFields = billingFieldsFromAccount(account);
    if (billingFields) Object.assign(draft, billingFields);
  }

  // Bulk number reservation: group drafts by invoice-counter scope (billing
  // account when it exists, owner otherwise) and reserve one contiguous
  // block per group with a single atomic $inc. The unique invoiceNumber
  // index remains the backstop for a lost counter race.
  const groups = new Map<
    string,
    { ownerId: string; billingAccountId?: string; drafts: InvoiceDraft[] }
  >();
  for (const draft of toCreate) {
    const billingAccountId = draft.billingAccountId || undefined;
    const accountExists = billingAccountId
      ? billingLookup.byAccountId.has(billingAccountId)
      : false;
    const key = accountExists ? `acc:${billingAccountId}` : `owner:${draft.ownerId}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        ownerId: draft.ownerId,
        billingAccountId: accountExists ? billingAccountId : undefined,
        drafts: [],
      };
      groups.set(key, group);
    }
    group.drafts.push(draft);
  }
  for (const group of groups.values()) {
    const numbers = await reserveInvoiceNumbers(group.ownerId, period, group.drafts.length, {
      billingAccountId: group.billingAccountId,
    });
    group.drafts.forEach((draft, index) => {
      draft.invoiceNumber = numbers[index];
    });
  }

  // Bulk insert in chunks. Duplicate-key failures mean a concurrent run
  // already generated the same lease/period (the partial unique
  // (leaseId, period) index is the idempotency backstop): count them as
  // skipped. Any other bulk error is rethrown.
  const INSERT_CHUNK_SIZE = 200;
  let created = 0;
  let skippedCount = skipped.length;
  const createdDocs: Array<{ _id: unknown }> = [];
  for (let i = 0; i < toCreate.length; i += INSERT_CHUNK_SIZE) {
    const chunk = toCreate.slice(i, i + INSERT_CHUNK_SIZE);
    try {
      const inserted = (await Invoice.insertMany(chunk, { ordered: false })) as Array<{
        _id: unknown;
      }>;
      created += inserted.length;
      createdDocs.push(...inserted);
    } catch (error) {
      const failure = error as {
        writeErrors?: Array<{ code?: number }>;
        insertedDocs?: Array<{ _id: unknown }>;
      };
      const writeErrors = failure.writeErrors;
      if (!Array.isArray(writeErrors)) throw error;
      if (writeErrors.some((writeError) => writeError.code !== 11000)) throw error;
      created += failure.insertedDocs?.length ?? chunk.length - writeErrors.length;
      createdDocs.push(...(failure.insertedDocs ?? []));
      skippedCount += writeErrors.length;
    }
  }

  // INV-7: water readings waiting for this unit and tenant go on first.
  for (const doc of createdDocs) {
    try {
      await attachWaterReadings(doc as never);
    } catch (error) {
      console.error(`[invoicing] water could not be added invoice=${String(doc._id)}`, error);
    }
  }

  // PAY-8: a tenant's credit pays the new invoice first. Best-effort per
  // invoice: a failure leaves the credit for the next one.
  for (const doc of createdDocs) {
    try {
      await applyCreditToInvoice(doc as never);
    } catch (error) {
      console.error(`[invoicing] credit could not be applied invoice=${String(doc._id)}`, error);
    }
  }

  return {
    created,
    skipped: skippedCount,
    createdIds: createdDocs.map((doc) => String(doc._id)),
  };
}

/**
 * Automatic monthly invoices (INV-3) begin with this month, the first whole
 * month after the release: an earlier month would already be past its due day.
 */
export const AUTO_INVOICES_FROM = "2027-01";

/**
 * Daily (INV-3): this month’s rent invoices for every active lease that has
 * none yet, made and issued without anyone pressing "Generate". Leases are
 * taken in pages; when the time budget runs out the rest are done the next
 * day (nothing is made twice).
 */
export async function runAutomaticInvoices(
  now: Date = new Date(),
  budgetMs = 20_000,
): Promise<Record<string, unknown>> {
  const period = currentPeriod(now);
  if (period < AUTO_INVOICES_FROM) return { skipped: `starts ${AUTO_INVOICES_FROM}` };
  await connectToDatabase();
  const started = Date.now();
  let lastId: unknown = null;
  let created = 0;
  let skipped = 0;
  for (;;) {
    const page = (await Lease.find({
      status: "active",
      ...(lastId ? { _id: { $gt: lastId } } : {}),
    })
      .select("_id")
      .sort({ _id: 1 })
      .limit(300)
      .lean()) as Array<{ _id: unknown }>;
    if (page.length === 0) break;
    lastId = page[page.length - 1]._id;
    const result = await generateInvoices({
      leaseFilter: { _id: { $in: page.map((row) => row._id) } },
      period,
      now,
    });
    created += result.created;
    skipped += result.skipped;
    if (page.length < 300) break;
    if (Date.now() - started > budgetMs) return { period, created, skipped, partial: true };
  }
  return { period, created, skipped };
}

/** One property’s due day and part-month rule (INV-1, INV-2). */
export async function rentTermsFor(propertyId: string): Promise<RentTerms> {
  const property = (await Property.findById(propertyId).select("billing").lean()) as {
    billing?: unknown;
  } | null;
  const billing = billingFor(property as never);
  return { dueDay: billing.dueDay, prorate: billing.prorate };
}

/** Unpaid totals of earlier months' open invoices, per tenant record. */
async function earlierBalances(tenantIds: string[], period: string) {
  const out = new Map<string, number>();
  if (tenantIds.length === 0) return out;
  const rows = (await Invoice.aggregate([
    {
      $match: {
        tenantId: { $in: tenantIds },
        status: { $in: [...OPEN_INVOICE_STATUSES] },
        period: { $lt: period },
        deletedAt: null,
      },
    },
    { $group: { _id: "$tenantId", due: { $sum: "$amountDue" }, paid: { $sum: "$amountPaid" } } },
  ])) as Array<{ _id: string; due?: number; paid?: number }> | undefined;
  for (const row of rows ?? []) {
    const owed = Math.round(((row.due ?? 0) - (row.paid ?? 0)) * 100) / 100;
    if (owed > 0) out.set(String(row._id), owed);
  }
  return out;
}
