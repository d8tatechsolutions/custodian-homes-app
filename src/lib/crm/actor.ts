import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import {
  cleanPermissions,
  isSalesTitle,
  SALES_PERMISSIONS,
  type SalesPermission,
  type SalesTitle,
} from "@/lib/crm/permissions";
import { connectToDatabase } from "@/lib/mongoose";
import { getTeamOwnerId } from "@/lib/team-membership";
import { DevelopmentBroker } from "@/models/Development";
import { User } from "@/models/User";

/**
 * Who is acting in the developer sales system (CRM, decision 2026-12-10):
 *
 * - developer: a verified-or-not developer account; everything in its projects.
 * - staff: a caretaker-role account on a developer's team with a sales title
 *   (Sales agent, Front desk, Finance) and the permissions switched on for them.
 * - broker: a broker added to one or more of the developer's projects; only
 *   their own leads and clients, and holds if the project allows it.
 *
 * Every CRM function takes this actor and scopes its queries to `developerId`.
 */
export type CrmActor =
  | {
      kind: "developer";
      userId: string;
      developerId: string;
      permissions: SalesPermission[];
    }
  | {
      kind: "staff";
      userId: string;
      developerId: string;
      title: SalesTitle;
      permissions: SalesPermission[];
    }
  | {
      kind: "broker";
      userId: string;
      developerId: string;
      /** The developer's projects this broker sells. */
      developmentIds: string[];
      permissions: SalesPermission[];
    };

export class CrmError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "CrmError";
  }
}

/** True when the actor may do `permission` (developers may do everything). */
export function can(actor: CrmActor, permission: SalesPermission): boolean {
  return actor.kind === "developer" || actor.permissions.includes(permission);
}

export function requireCan(actor: CrmActor, permission: SalesPermission): void {
  if (!can(actor, permission)) throw new CrmError("You don't have access to this.", 403);
}

export function requireDeveloper(actor: CrmActor): void {
  if (actor.kind !== "developer") throw new CrmError("Only the developer can do this.", 403);
}

/** Developer and finance see money, notes and other projects' payments. */
export function seesMoney(actor: CrmActor): boolean {
  return actor.kind === "developer" || actor.permissions.includes("money_view");
}

/** Permissions a broker on a project has: their own leads, clients and holds. */
const BROKER_PERMISSIONS: SalesPermission[] = ["leads_work", "leads_add", "units_hold"];

interface UserRow {
  _id: unknown;
  role?: string;
  accountType?: string;
  isActive?: boolean;
  staffTitle?: string;
  salesPermissions?: string[];
}

async function isDeveloperAccount(userId: string): Promise<boolean> {
  if (!userId) return false;
  const owner = (await User.findById(userId).select("role accountType isActive").lean()) as {
    role?: string;
    accountType?: string;
    isActive?: boolean;
  } | null;
  return Boolean(owner?.isActive && owner.role === "admin" && owner.accountType === "developer");
}

/**
 * Resolves the actor for a user. A broker may sell for several developers, so
 * the developer is named (`forDeveloperId`) when the broker acts; staff and
 * developers act for their own developer only.
 */
export async function resolveCrmActor(
  userId: string,
  forDeveloperId?: string,
): Promise<CrmActor | null> {
  await connectToDatabase();
  const user = (await User.findById(userId)
    .select("role accountType isActive staffTitle salesPermissions")
    .lean()) as UserRow | null;
  if (!user?.isActive) return null;

  if (user.role === "admin" && user.accountType === "developer") {
    return { kind: "developer", userId, developerId: userId, permissions: [...SALES_PERMISSIONS] };
  }

  if (user.role === "caretaker" && isSalesTitle(user.staffTitle)) {
    const developerId = await getTeamOwnerId(userId);
    if (!developerId || !(await isDeveloperAccount(developerId))) return null;
    if (forDeveloperId && forDeveloperId !== developerId) return null;
    return {
      kind: "staff",
      userId,
      developerId,
      title: user.staffTitle,
      permissions: cleanPermissions(user.salesPermissions ?? []),
    };
  }

  if (user.role === "broker") {
    const rows = (await DevelopmentBroker.find({ brokerUserId: userId, status: "active" })
      .select("developmentId developerId")
      .lean()) as { developmentId: string; developerId: string }[];
    const developers = [...new Set(rows.map((r) => r.developerId))];
    const developerId = forDeveloperId ?? (developers.length === 1 ? developers[0] : "");
    if (!developerId || !developers.includes(developerId)) return null;
    return {
      kind: "broker",
      userId,
      developerId,
      developmentIds: rows.filter((r) => r.developerId === developerId).map((r) => r.developmentId),
      permissions: [...BROKER_PERMISSIONS],
    };
  }
  return null;
}

/** For routes: the signed-in CRM actor, or a 401 / 403 response. */
export async function crmActor(
  request: NextRequest,
  forDeveloperId?: string,
): Promise<CrmActor | NextResponse> {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const actor = await resolveCrmActor(auth.userId, forDeveloperId);
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return actor;
}
