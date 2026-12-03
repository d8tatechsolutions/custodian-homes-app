import type { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongoose";
import { isAppRequest, issueSession } from "@/lib/session";
import { Lease } from "@/models/Lease";
import { Tenant } from "@/models/Tenant";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

/**
 * Member ⇄ tenant (client decision 2026-12-03). A member becomes a tenant when
 * an application is approved or an owner's invitation is accepted, and goes
 * back to member when their last tenancy ends; their history stays readable.
 * Every change is conditional on the current role, so it never touches staff,
 * owners or brokers, and repeating it is harmless. The session picks the new
 * role up on its next check (`/api/auth/me` re-issues it when the role changed).
 */

/** Member → tenant. Returns true when the role changed. */
export async function becomeTenant(userId: string): Promise<boolean> {
  if (!userId) return false;
  await connectToDatabase();
  const result = await User.updateOne(
    { _id: userId, role: "member" },
    { $set: { role: "tenant" } },
  );
  return (result?.modifiedCount ?? 0) > 0;
}

/** True while the account still holds a tenancy: an active lease or an occupied unit. */
export async function hasActiveTenancy(userId: string): Promise<boolean> {
  await connectToDatabase();
  const records = (await Tenant.find({ userId, deletedAt: null }).select("_id").lean()) as {
    _id: unknown;
  }[];
  const occupantIds = [userId, ...records.map((r) => String(r._id))];
  const [lease, unit] = await Promise.all([
    records.length > 0
      ? Lease.exists({ tenantId: { $in: records.map((r) => String(r._id)) }, status: "active" })
      : Promise.resolve(null),
    Unit.exists({ tenantId: { $in: occupantIds }, deletedAt: null }),
  ]);
  return Boolean(lease || unit);
}

/** Tenant → member once nothing is left. Returns true when the role changed. */
export async function returnToMemberIfNoTenancy(userId: string): Promise<boolean> {
  if (!userId) return false;
  if (await hasActiveTenancy(userId)) return false;
  const result = await User.updateOne(
    { _id: userId, role: "tenant" },
    { $set: { role: "member" } },
  );
  return (result?.modifiedCount ?? 0) > 0;
}

/**
 * After a tenancy ends: back to member when nothing is left. Best-effort: the
 * move-out or lease change has already been saved, so a failure here is logged
 * and retried by the next end of tenancy, never shown as an error.
 */
export async function settleAccountRole(userId: string): Promise<void> {
  try {
    await returnToMemberIfNoTenancy(userId);
  } catch (error) {
    console.error("account-role: could not settle the account role", error);
  }
}

/** The account behind a tenant record, if it has one. */
export async function accountOfTenantRecord(tenantId: string): Promise<string> {
  await connectToDatabase();
  const row = (await Tenant.findById(tenantId).select("userId").lean()) as {
    userId?: string;
  } | null;
  return row?.userId ?? "";
}

/**
 * After the signed-in person's own role changed (they accepted an invitation),
 * sign the session again with the new role so the very next page opens the
 * right dashboard.
 */
export async function reissueSessionFor(
  request: Request,
  response: NextResponse,
  userId: string,
): Promise<NextResponse> {
  const user = (await User.findById(userId).select("email role name tokenVersion").lean()) as {
    _id: unknown;
    email?: string;
    role: string;
    name?: string;
    tokenVersion?: number;
  } | null;
  if (!user) return response;
  return issueSession(
    response,
    { ...user, email: user.email ?? "" },
    { app: isAppRequest(request) },
  );
}
