import { recordAudit } from "@/lib/audit-records";
import { connectToDatabase } from "@/lib/mongoose";
import { Lease } from "@/models/Lease";
import { Tenant } from "@/models/Tenant";

/**
 * Keeping tenant records (client decision OPS-3, 2026-12-03): a tenant record
 * is kept for 7 years after the tenant leaves (for invoices, receipts and the
 * owner's books), then anonymised: the name becomes "Former tenant" and the
 * contact details and notes are removed. Amounts and dates stay. Removed
 * records count too. The Privacy Policy says the same.
 */

export const RETENTION_YEARS = 7;
const YEAR_MS = 365.25 * 86_400_000;

export async function runTenantRetention(now: Date = new Date()): Promise<{ anonymised: number }> {
  await connectToDatabase();
  const cutoff = new Date(now.getTime() - RETENTION_YEARS * YEAR_MS);
  const candidates = (await Tenant.find({
    anonymisedAt: null,
    status: { $ne: "active" },
    updatedAt: { $lte: cutoff },
  })
    .setOptions({ withDeleted: true })
    .select("_id")
    .limit(200)
    .lean()) as Array<{ _id: unknown }>;
  let anonymised = 0;
  for (const tenant of candidates) {
    const id = String(tenant._id);
    const leases = (await Lease.find({ tenantId: id })
      .setOptions({ withDeleted: true })
      .select("status endDate updatedAt")
      .lean()) as Array<{ status: string; endDate?: Date | null; updatedAt?: Date }>;
    if (leases.some((l) => l.status === "active")) continue;
    const lastDay = Math.max(
      0,
      ...leases.map((l) => new Date(l.endDate ?? l.updatedAt ?? 0).getTime()),
    );
    if (lastDay > cutoff.getTime()) continue;
    const result = await Tenant.updateOne(
      { _id: tenant._id, anonymisedAt: null },
      {
        $set: {
          name: "Former tenant",
          email: "",
          phone: "",
          notes: "",
          userId: "",
          anonymisedAt: now,
        },
      },
    ).setOptions({ withDeleted: true });
    if ((result?.modifiedCount ?? 0) === 0) continue;
    anonymised += 1;
    await recordAudit({
      actor: { userId: "system", role: "system" },
      action: "tenant.anonymised",
      entityType: "tenant",
      entityId: id,
    });
  }
  return { anonymised };
}
