import { getManagedOwnerId } from "@/lib/managed-owner";
import { connectToDatabase } from "@/lib/mongoose";
import { ManagerAppointment } from "@/models/ManagerAppointment";
import { Property } from "@/models/Property";
import { TeamMembership } from "@/models/TeamMembership";
import { User } from "@/models/User";

/**
 * Agents on several owners' teams (client decision 2026-12-10).
 *
 * - Only agents (caretakers with the Agent title) may be on more than one
 *   owner's team at a time. Everyone else keeps one team (decision 2026-11-29).
 * - On one team, the account's own `privileges` are the switches, as before.
 * - On several teams, each team place (`TeamMembership.privileges`) holds that
 *   owner's switches and applies only on that owner's properties (and the
 *   properties that owner runs as an appointed manager). The account keeps the
 *   union, which only decides which buttons the agent's screens show; access is
 *   still checked per property through `ManagementAssignment`.
 */

interface MembershipRow {
  ownerId: string;
  memberUserId: string;
  privileges?: string[];
  createdAt?: Date;
}

/** Only agents may be on several owners' teams at once. */
export function maySeveralTeams(
  user: { role?: string; staffTitle?: string | null } | null | undefined,
): boolean {
  return user?.role === "caretaker" && user.staffTitle === "agent";
}

async function activeMemberships(memberUserId: string): Promise<MembershipRow[]> {
  return TeamMembership.find({ memberUserId, status: "active" })
    .sort({ createdAt: 1 })
    .select("ownerId memberUserId privileges createdAt")
    .lean<MembershipRow[]>();
}

/**
 * Every owner whose team the person is on: accepted team places, oldest first;
 * for older accounts with no team place, the owner of their assigned properties.
 */
export async function getTeamOwnerIds(memberUserId: string): Promise<string[]> {
  await connectToDatabase();
  const rows = await activeMemberships(memberUserId);
  if (rows.length > 0) return [...new Set(rows.map((row) => row.ownerId))];
  const managed = await getManagedOwnerId(memberUserId);
  return managed ? [managed] : [];
}

/** True when the person holds more than one team place. */
export async function isOnSeveralTeams(memberUserId: string): Promise<boolean> {
  await connectToDatabase();
  return (await TeamMembership.countDocuments({ memberUserId, status: "active" })) > 1;
}

/**
 * The properties an owner's team works on: the owner's own and those the owner
 * runs as an appointed property manager.
 */
export async function teamPropertyIds(ownerId: string): Promise<string[]> {
  if (!ownerId) return [];
  await connectToDatabase();
  const [owned, managed] = await Promise.all([
    Property.find({ ownerId }).select("_id").lean<{ _id: unknown }[]>(),
    ManagerAppointment.find({ managerUserId: ownerId, status: "active" })
      .select("propertyId")
      .lean<{ propertyId: string }[]>(),
  ]);
  return [
    ...new Set([...owned.map((p) => String(p._id)), ...managed.map((a) => String(a.propertyId))]),
  ];
}

/** The owners whose team may work on a property: its owner, then its appointed manager. */
async function propertyTeamOwners(propertyId: string): Promise<string[]> {
  const [property, appointment] = await Promise.all([
    Property.findById(propertyId).select("ownerId").lean<{ ownerId?: string } | null>(),
    ManagerAppointment.findOne({ propertyId, status: "active" })
      .select("managerUserId")
      .lean<{ managerUserId?: string } | null>(),
  ]);
  return [property?.ownerId, appointment?.managerUserId].filter(Boolean).map(String);
}

export function unionPrivileges(rows: { privileges?: string[] }[]): string[] {
  return [...new Set(rows.flatMap((row) => row.privileges ?? []))];
}

/**
 * The switches that apply to a caretaker on one property: the account's own on
 * one team (or none); on several teams, those of the team that covers the
 * property (none when no team covers it).
 */
export async function caretakerPrivilegesOn(
  memberUserId: string,
  propertyId: string,
  accountPrivileges: string[],
): Promise<string[]> {
  await connectToDatabase();
  const rows = await activeMemberships(memberUserId);
  if (rows.length < 2) return accountPrivileges;
  const owners = await propertyTeamOwners(propertyId);
  for (const owner of owners) {
    const row = rows.find((r) => r.ownerId === owner);
    if (row) return row.privileges ?? [];
  }
  return [];
}

/**
 * The switches each owner gave the people listed, for people on several teams
 * only (the first of `ownerIds` that has a team place wins). People on one team
 * are left out: their account's own switches apply.
 */
export async function teamPrivilegesFor(
  memberUserIds: string[],
  ownerIds: string[],
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (memberUserIds.length === 0 || ownerIds.length === 0) return result;
  await connectToDatabase();
  const rows = await TeamMembership.find({
    memberUserId: { $in: memberUserIds },
    status: "active",
  })
    .select("ownerId memberUserId privileges")
    .lean<MembershipRow[]>();
  const byMember = new Map<string, MembershipRow[]>();
  for (const row of rows) {
    const list = byMember.get(row.memberUserId) ?? [];
    list.push(row);
    byMember.set(row.memberUserId, list);
  }
  for (const [member, list] of byMember) {
    if (list.length < 2) continue;
    for (const owner of ownerIds) {
      const row = list.find((r) => r.ownerId === owner);
      if (row) {
        result.set(member, row.privileges ?? []);
        break;
      }
    }
  }
  return result;
}

/**
 * Before an agent joins a second team: writes the switches they have now onto
 * each current team place, and opens a team place for an older account that
 * only has property assignments, so every owner keeps exactly what they set.
 */
export async function keepCurrentTeamPrivileges(
  memberUserId: string,
  accountPrivileges: string[],
): Promise<void> {
  await connectToDatabase();
  const owners = await getTeamOwnerIds(memberUserId);
  const now = new Date();
  for (const ownerId of owners) {
    const existing = await TeamMembership.findOne({ ownerId, memberUserId, status: "active" })
      .select("_id")
      .lean<{ _id: unknown } | null>();
    if (existing) {
      await TeamMembership.updateOne(
        { _id: existing._id },
        { $set: { privileges: accountPrivileges } },
      );
    } else {
      await TeamMembership.create({
        ownerId,
        memberUserId,
        role: "caretaker",
        status: "active",
        privileges: accountPrivileges,
        invitedByUserId: ownerId,
        respondedAt: now,
      });
    }
  }
}

/**
 * Saves the switches an owner set for a caretaker. On one team the account's
 * own switches change (as before) and every assignment follows; on several
 * teams only that owner's team place changes, and `propertyIds` lists the
 * properties whose assignments must follow.
 */
export async function setTeamPrivileges(input: {
  memberUserId: string;
  ownerId: string;
  privileges: string[];
}): Promise<{ severalTeams: boolean; accountPrivileges: string[]; propertyIds: string[] }> {
  await connectToDatabase();
  const { memberUserId, ownerId, privileges } = input;
  if (ownerId) {
    await TeamMembership.updateOne(
      { ownerId, memberUserId, status: "active" },
      { $set: { privileges } },
    );
  }
  const rows = await activeMemberships(memberUserId);
  if (rows.length < 2 || !ownerId) {
    await User.updateOne({ _id: memberUserId }, { $set: { privileges } });
    return { severalTeams: false, accountPrivileges: privileges, propertyIds: [] };
  }
  const accountPrivileges = unionPrivileges(rows);
  await User.updateOne({ _id: memberUserId }, { $set: { privileges: accountPrivileges } });
  return { severalTeams: true, accountPrivileges, propertyIds: await teamPropertyIds(ownerId) };
}
