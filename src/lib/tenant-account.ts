import { Tenant } from "@/models/Tenant";
import { Unit } from "@/models/Unit";

/**
 * Tenants without an account (decision 2026-12-02).
 *
 * Staff can keep a tenant who doesn't use the platform: the tenant record has
 * `noAccount: true` and no `userId`. Leases, invoices and payments already
 * point at the tenant record, so they work as for anyone else. The one place
 * that holds account ids is `Unit.tenantId`, so such a tenant occupies a unit
 * under the tenant record's own id until they get an account.
 */

/** The id a tenant occupies units under: their account, or the record itself. */
export function occupantIdFor(tenant: { _id: unknown; userId?: string | null }): string {
  return tenant.userId ? String(tenant.userId) : String(tenant._id);
}

/**
 * Link tenant records to an account. Every unit the records occupy now lists
 * the account instead of the record id, so the tenant sees their home,
 * invoices and requests after signing in. Returns how many records changed.
 */
export async function linkTenantRecords(
  filter: Record<string, unknown>,
  userId: string,
): Promise<number> {
  if (!userId) return 0;
  const rows = (await Tenant.find(filter).select("_id userId").lean()) as Array<{
    _id: unknown;
    userId?: string;
  }>;
  if (rows.length === 0) return 0;

  await Tenant.updateMany(
    { _id: { $in: rows.map((row) => row._id) } },
    { $set: { userId, noAccount: false } },
  );

  for (const row of rows) {
    const recordId = String(row._id);
    // Add the account before removing the record id, so the unit never looks empty.
    await Unit.updateMany({ tenantId: recordId }, { $addToSet: { tenantId: userId } });
    await Unit.updateMany({ tenantId: recordId }, { $pull: { tenantId: recordId } });
  }
  return rows.length;
}
