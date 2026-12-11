import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveRequestContext } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import type { Action, Role } from "@/lib/permissions";
import { Property } from "@/models/Property";
import { Tenant } from "@/models/Tenant";
import { Unit } from "@/models/Unit";

export interface InvoiceActor {
  role: Role;
  userId: string;
  managedByOwnerId: string;
  /** Every owner of the staff member's assigned properties (an agent may work for several). */
  managedOwnerIds: string[];
  assignedPropertyIds: string[];
  propertyScopeIds: string[];
  assignedBlockIds: string[];
  assignedUnitIds: string[];
  assignedTenantIds: string[];
  /** Custodian/caretaker scope resolved from ManagementAssignment (not legacy fields). */
  staffAssignmentBacked?: boolean;
}

export async function resolveInvoiceActor(
  request: NextRequest,
  action?: Action,
): Promise<InvoiceActor | NextResponse> {
  const ctx = await resolveRequestContext(request);
  if (!ctx.auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = ctx.user;
  if (!user?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = String(user._id);
  const managedByOwnerId =
    user.role === "custodian" || user.role === "caretaker" ? await ctx.managedOwnerId() : "";
  const managedOwnerIds =
    user.role === "custodian" || user.role === "caretaker" ? await ctx.managedOwnerIds() : [];
  let assignedPropertyIds: string[] = [];
  let propertyScopeIds: string[] = [];
  let assignedBlockIds: string[] = [];
  let assignedUnitIds: string[] = [];
  let assignedTenantIds: string[] = [];

  let staffAssignmentBacked = false;

  if ((user.role === "custodian" || user.role === "caretaker") && action) {
    // Assignment-only scoping: un-backfilled staff get empty scope.
    const staffScope = await ctx.assignmentScope(user.role, action);
    assignedPropertyIds = staffScope.assignedPropertyIds;
    propertyScopeIds = staffScope.propertyScopeIds;
    assignedBlockIds = staffScope.assignedBlockIds;
    assignedUnitIds = staffScope.assignedUnitIds;
    assignedTenantIds = staffScope.assignedTenantIds;
    staffAssignmentBacked = staffScope.hasAssignments;
  }

  if (user.role === "admin" && action) {
    const scope = await ctx.assignmentScope("admin", action);
    assignedPropertyIds = scope.assignedPropertyIds;
    propertyScopeIds = scope.propertyScopeIds;
    assignedBlockIds = scope.assignedBlockIds;
    assignedUnitIds = scope.assignedUnitIds;
    assignedTenantIds = scope.assignedTenantIds;
  }

  return {
    role: user.role,
    userId,
    managedByOwnerId,
    managedOwnerIds,
    assignedPropertyIds,
    propertyScopeIds,
    assignedBlockIds,
    assignedUnitIds,
    assignedTenantIds,
    staffAssignmentBacked,
  };
}

export async function resolveTenantActor(request: NextRequest): Promise<string | NextResponse> {
  const ctx = await resolveRequestContext(request);
  if (!ctx.auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.user && !ctx.user.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // A member who used to rent still sees, and can settle, their own invoices
  // (decision 2026-12-03); everything below is scoped to their tenant records.
  if (ctx.user?.role !== "tenant" && ctx.user?.role !== "member") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return ctx.auth.userId;
}

export interface DashboardActor {
  role: Role;
  userId: string;
  managedByOwnerId: string;
  /** Every owner of the staff member's assigned properties (an agent may work for several). */
  managedOwnerIds: string[];
  assignedPropertyIds: string[];
  tenantIds: string[];
  tenantPropertyIds: string[];
  tenantOwnerIds: string[];
  propertyScopeIds: string[];
  assignedBlockIds: string[];
  assignedUnitIds: string[];
  assignedTenantIds: string[];
  /** Custodian/caretaker scope resolved from ManagementAssignment (not legacy fields). */
  staffAssignmentBacked?: boolean;
}

/**
 * Resolves the authenticated user plus the scoping ids the communications
 * routes need. Tenants get their bound Tenant row ids, property ids and owner
 * ids; staff get their assigned property ids from active assignments. Owners,
 * admins and system-admins derive no managed owner.
 */
export async function resolveDashboardActor(
  request: NextRequest,
  action?: Action,
): Promise<DashboardActor | NextResponse> {
  const ctx = await resolveRequestContext(request);
  if (!ctx.auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = ctx.user;
  if (!user?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = String(user._id);
  const managedByOwnerId =
    user.role === "custodian" || user.role === "caretaker" ? await ctx.managedOwnerId() : "";
  const managedOwnerIds =
    user.role === "custodian" || user.role === "caretaker" ? await ctx.managedOwnerIds() : [];
  let assignedPropertyIds: string[] = [];
  let tenantIds: string[] = [];
  let tenantPropertyIds: string[] = [];
  let tenantOwnerIds: string[] = [];
  let propertyScopeIds: string[] = [];
  let assignedBlockIds: string[] = [];
  let assignedUnitIds: string[] = [];
  let assignedTenantIds: string[] = [];

  let staffAssignmentBacked = false;

  if ((user.role === "custodian" || user.role === "caretaker") && action) {
    // Assignment-only scoping: un-backfilled staff get empty scope.
    const staffScope = await ctx.assignmentScope(user.role, action);
    assignedPropertyIds = staffScope.assignedPropertyIds;
    propertyScopeIds = staffScope.propertyScopeIds;
    assignedBlockIds = staffScope.assignedBlockIds;
    assignedUnitIds = staffScope.assignedUnitIds;
    assignedTenantIds = staffScope.assignedTenantIds;
    staffAssignmentBacked = staffScope.hasAssignments;
  }

  if (user.role === "admin" && action) {
    const scope = await ctx.assignmentScope("admin", action);
    assignedPropertyIds = scope.assignedPropertyIds;
    propertyScopeIds = scope.propertyScopeIds;
    assignedBlockIds = scope.assignedBlockIds;
    assignedUnitIds = scope.assignedUnitIds;
    assignedTenantIds = scope.assignedTenantIds;
    tenantIds = scope.assignedTenantIds;
    tenantPropertyIds = scope.propertyScopeIds;
  }

  // One Tenant query supplies the bound row ids, property ids and owner ids
  // (the split `resolveTenantIds` query is folded in for a single round-trip).
  if (user.role === "tenant") {
    const rows = await ctx.tenantRows();
    tenantIds = rows.map((t) => String(t._id));
    tenantPropertyIds = rows.map((t) => t.propertyId).filter(Boolean);
    tenantOwnerIds = rows.map((t) => t.ownerId).filter(Boolean);
  }

  return {
    role: user.role,
    userId,
    managedByOwnerId,
    managedOwnerIds,
    assignedPropertyIds,
    tenantIds,
    tenantPropertyIds,
    tenantOwnerIds,
    propertyScopeIds,
    assignedBlockIds,
    assignedUnitIds,
    assignedTenantIds,
    staffAssignmentBacked,
  };
}

/**
 * Resolves property ids to their titles with a single `$in` query. Missing ids
 * are simply absent from the returned map.
 */
export async function propertyTitleMap(propertyIds: string[]): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(propertyIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();
  await connectToDatabase();
  const properties = await Property.find({ _id: { $in: uniqueIds } })
    .select("_id title")
    .lean();
  return new Map(properties.map((p) => [String(p._id), p.title]));
}

/**
 * Resolves unit ids to their display names with a single `$in` query. Missing
 * ids are simply absent from the returned map.
 */
export async function unitNameMap(unitIds: string[]): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(unitIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();
  await connectToDatabase();
  const units = await Unit.find({ _id: { $in: uniqueIds } })
    .select("_id name")
    .lean();
  return new Map(units.map((u) => [String(u._id), u.name]));
}

export async function resolveTenantIds(userId: string): Promise<string[]> {
  await connectToDatabase();
  const tenantRows = await Tenant.find({ userId, deletedAt: null }).select("_id").lean();
  return tenantRows.map((t) => String(t._id));
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return (await request.json()) as unknown;
  } catch {
    return {};
  }
}

export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

/**
 * True when a duplicate-key failure is the invoice-number backstop (as opposed
 * to the lease+period uniqueness rule). Missing `keyPattern` (stubbed errors)
 * is treated as a number collision so callers can safely retry.
 */
export function isInvoiceNumberCollision(error: unknown): boolean {
  if (!isDuplicateKeyError(error)) return false;
  const keyPattern = (error as { keyPattern?: Record<string, unknown> }).keyPattern;
  return !keyPattern || "invoiceNumber" in keyPattern;
}

/**
 * The owner a caretaker's or custodian's new record belongs to. Staff on one
 * owner's team: that owner, as before. An agent on several owners' teams
 * (decision 2026-12-10): the owner of the property it is about, which must be
 * one of theirs; `null` when there is no property to tell (the route asks the
 * person to choose one) or the property is not theirs.
 */
export async function staffOwnerFor(
  actor: { role: Role; managedByOwnerId: string; managedOwnerIds: string[] },
  propertyId: string,
): Promise<string | null> {
  if (actor.role !== "caretaker" || actor.managedOwnerIds.length <= 1) {
    return actor.managedByOwnerId;
  }
  if (!propertyId) return null;
  await connectToDatabase();
  const property = (await Property.findById(propertyId).select("ownerId").lean()) as {
    ownerId?: string;
  } | null;
  const ownerId = String(property?.ownerId ?? "");
  return actor.managedOwnerIds.includes(ownerId) ? ownerId : null;
}
