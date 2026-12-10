import { recordAudit } from "@/lib/audit-records";
import { CrmError } from "@/lib/crm/actor";
import {
  cleanPermissions,
  isSalesTitle,
  type SalesPermission,
  type SalesTitle,
  TITLE_DEFAULT_PERMISSIONS,
} from "@/lib/crm/permissions";
import { connectToDatabase } from "@/lib/mongoose";
import { getTeamMemberIds } from "@/lib/team-membership";
import { getTeamOwnerIds } from "@/lib/team-privileges";
import { User } from "@/models/User";

/**
 * Sales titles on a developer's team (CRM, decision 2026-12-10). The developer
 * gives a caretaker on their team a title (Sales agent, Front desk, Finance)
 * and switches each sales permission on or off. Taking the title away (back to
 * Caretaker or Agent) clears the sales permissions.
 */

export type TeamTitle = "caretaker" | "agent" | SalesTitle;

export interface SalesTeamMember {
  id: string;
  name: string;
  email: string;
  phone: string;
  title: TeamTitle;
  permissions: SalesPermission[];
}

function titleOf(staffTitle: string | undefined): TeamTitle {
  if (staffTitle === "agent") return "agent";
  if (isSalesTitle(staffTitle)) return staffTitle;
  return "caretaker";
}

/** The developer's team (caretaker-role members) with titles and permissions. */
export async function listSalesTeam(developerId: string): Promise<SalesTeamMember[]> {
  await connectToDatabase();
  const ids = await getTeamMemberIds(developerId, "caretaker");
  if (ids.length === 0) return [];
  const rows = (await User.find({ _id: { $in: ids }, isActive: true })
    .select("name email phone staffTitle salesPermissions")
    .sort({ name: 1 })
    .lean()) as {
    _id: unknown;
    name?: string;
    email?: string;
    phone?: string;
    staffTitle?: string;
    salesPermissions?: string[];
  }[];
  return rows.map((r) => ({
    id: String(r._id),
    name: r.name ?? "",
    email: r.email ?? "",
    phone: r.phone ?? "",
    title: titleOf(r.staffTitle),
    permissions: isSalesTitle(r.staffTitle) ? cleanPermissions(r.salesPermissions ?? []) : [],
  }));
}

/** Active sales staff of a developer with a given permission (for share-out and alerts). */
export async function salesStaffWith(
  developerId: string,
  permission: SalesPermission,
): Promise<string[]> {
  const team = await listSalesTeam(developerId);
  return team.filter((m) => m.permissions.includes(permission)).map((m) => m.id);
}

export async function setTeamTitle(input: {
  developerId: string;
  memberId: string;
  title: TeamTitle;
  /** Omitted: a new sales title starts with its defaults; the same title keeps its own. */
  permissions?: readonly string[];
}): Promise<SalesTeamMember> {
  await connectToDatabase();
  const member = (await User.findById(input.memberId)
    .select("role isActive staffTitle salesPermissions name email phone")
    .lean()) as {
    _id: unknown;
    role?: string;
    isActive?: boolean;
    staffTitle?: string;
    salesPermissions?: string[];
    name?: string;
    email?: string;
    phone?: string;
  } | null;
  if (!member?.isActive || member.role !== "caretaker") {
    throw new CrmError("Only caretakers on your team can be given a sales title.", 400);
  }
  const teamOwners = await getTeamOwnerIds(input.memberId);
  if (!teamOwners.includes(input.developerId)) {
    throw new CrmError("This person is not on your team.", 403);
  }
  // An agent on several owners' teams (decision 2026-12-10) stays an agent:
  // sales staff work for one developer.
  if (teamOwners.length > 1 && input.title !== "agent") {
    throw new CrmError(
      "This agent works on several owners' teams, so they can't be given a sales title.",
      409,
    );
  }

  const before = { staffTitle: member.staffTitle ?? "", salesPermissions: member.salesPermissions };
  let staffTitle: string;
  let permissions: SalesPermission[];
  if (isSalesTitle(input.title)) {
    staffTitle = input.title;
    if (input.permissions) permissions = cleanPermissions(input.permissions);
    else if (member.staffTitle === input.title)
      permissions = cleanPermissions(member.salesPermissions ?? []);
    else permissions = [...TITLE_DEFAULT_PERMISSIONS[input.title]];
  } else {
    staffTitle = input.title === "agent" ? "agent" : "";
    permissions = [];
  }

  await User.updateOne(
    { _id: input.memberId },
    { $set: { staffTitle, salesPermissions: permissions } },
  );
  await recordAudit({
    actor: { userId: input.developerId, role: "admin" },
    action: "crm.team_title_changed",
    entityType: "user",
    entityId: input.memberId,
    before,
    after: { staffTitle, salesPermissions: permissions },
  });
  return {
    id: input.memberId,
    name: member.name ?? "",
    email: member.email ?? "",
    phone: member.phone ?? "",
    title: titleOf(staffTitle),
    permissions,
  };
}
