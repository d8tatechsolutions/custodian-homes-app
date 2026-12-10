import { isValidObjectId } from "mongoose";
import { caretakerPrivilegeActions, roleMaximumActions } from "@/lib/authorization-policy";
import { getStaffIdsForOwner } from "@/lib/managed-owner";
import { caretakerPrivilegesOn } from "@/lib/team-privileges";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { User } from "@/models/User";

/**
 * Mirrors a property's staff lists into `ManagementAssignment` rows — the only
 * authorization source. Caretaker permissions are derived from the user's
 * privilege set so privilege changes keep working; custodians get their role
 * maximum.
 */
export async function syncPropertyStaffAssignments(input: {
  propertyId: string;
  caretakerIds: string[];
  custodianIds: string[];
  grantedByUserId: string;
}): Promise<void> {
  const now = new Date();
  const caretakerIds = [...new Set(input.caretakerIds)];
  const custodianIds = [...new Set(input.custodianIds)];
  const principals = [...new Set([...caretakerIds, ...custodianIds])];

  // Revoke staff no longer bound to this property (never touches admins).
  await ManagementAssignment.updateMany(
    {
      propertyId: input.propertyId,
      accessRole: { $in: ["caretaker", "custodian"] },
      status: "active",
      ...(principals.length > 0 ? { principalUserId: { $nin: principals } } : {}),
    },
    {
      $set: {
        status: "revoked",
        revokedAt: now,
        revokedByUserId: input.grantedByUserId,
      },
    },
  );

  if (principals.length === 0) return;

  const users = await User.find({ _id: { $in: principals } })
    .select("_id role privileges")
    .lean();
  const usersById = new Map(users.map((user) => [String(user._id), user]));

  const upsert = async (principalUserId: string, accessRole: "caretaker" | "custodian") => {
    const user = usersById.get(principalUserId);
    if (!user) return;
    if (accessRole === "caretaker" && user.role !== "caretaker") return;
    if (accessRole === "custodian" && user.role !== "custodian") return;

    // An agent on several owners' teams gets the switches of the team that
    // covers this property (decision 2026-12-10); everyone else their own.
    const permissions =
      accessRole === "caretaker"
        ? caretakerPrivilegeActions(
            await caretakerPrivilegesOn(
              principalUserId,
              input.propertyId,
              (user.privileges ?? []) as string[],
            ),
          ).actions
        : roleMaximumActions("custodian");

    // Deactivate any other active row for this principal/property/role so the
    // partial unique index never sees two active rows.
    await ManagementAssignment.updateMany(
      {
        principalUserId,
        accessRole,
        propertyId: input.propertyId,
        status: "active",
      },
      { $set: { status: "revoked", revokedAt: now, revokedByUserId: input.grantedByUserId } },
    );
    await ManagementAssignment.updateOne(
      {
        principalUserId,
        accessRole,
        scopeType: "property",
        propertyId: input.propertyId,
        blockId: "",
        unitId: "",
      },
      {
        $set: {
          permissions: [...permissions],
          status: "active",
          startsAt: now,
          endsAt: null,
          grantedByUserId: input.grantedByUserId,
          grantedAt: now,
          acceptedAt: now,
          revokedAt: null,
          revokedByUserId: "",
          reason: "Property staff binding",
          source: "system",
        },
      },
      { upsert: true },
    );
  };

  for (const id of caretakerIds) await upsert(id, "caretaker");
  for (const id of custodianIds) await upsert(id, "custodian");
}

/**
 * Re-derives permissions on a caretaker's existing property assignments after
 * their privilege set changes. `propertyIds` limits it to one owner's
 * properties (an agent on several teams, decision 2026-12-10).
 */
export async function syncCaretakerPrivilegeAssignments(
  caretakerId: string,
  privileges: string[],
  grantedByUserId: string,
  propertyIds?: string[],
): Promise<void> {
  const permissions = caretakerPrivilegeActions(privileges).actions;
  if (propertyIds && propertyIds.length === 0) return;
  await ManagementAssignment.updateMany(
    {
      principalUserId: caretakerId,
      accessRole: "caretaker",
      status: "active",
      ...(propertyIds ? { propertyId: { $in: propertyIds } } : {}),
    },
    { $set: { permissions: [...permissions], grantedByUserId, grantedAt: new Date() } },
  );
}

export async function validatePropertyStaffAssignments(
  /** The property's owner, or the owner and its appointed manager, whose teams may staff it. */
  ownerId: string | string[],
  assignments: { caretakerIds?: string[]; custodianIds?: string[] },
  retainedAssignments: { caretakerIds?: string[]; custodianIds?: string[] } = {},
): Promise<string | null> {
  const teams = [
    {
      field: "caretakerIds",
      role: "caretaker",
      ids: assignments.caretakerIds,
      retainedIds: retainedAssignments.caretakerIds ?? [],
    },
    {
      field: "custodianIds",
      role: "custodian",
      ids: assignments.custodianIds,
      retainedIds: retainedAssignments.custodianIds ?? [],
    },
  ] as const;

  for (const team of teams) {
    const ids = team.ids;
    if (ids === undefined) continue;

    if (new Set(ids).size !== ids.length) {
      return `${team.field} cannot contain duplicate user IDs`;
    }
    if (ids.some((id) => !isValidObjectId(id))) {
      return `${team.field} must contain valid user IDs`;
    }
    if (ids.length === 0) continue;

    const users = await User.find({
      _id: { $in: ids },
      role: team.role,
    })
      .select("_id isActive isVerified")
      .lean();
    const retainedIds = new Set(team.retainedIds);
    const eligibleIds = new Set(
      users
        .filter(
          (user) =>
            (user.isActive !== false && user.isVerified !== false) ||
            retainedIds.has(String(user._id)),
        )
        .map((user) => String(user._id)),
    );
    if (ids.some((id) => !eligibleIds.has(id))) {
      return `${team.field} must reference active ${team.role}s assigned to this property owner`;
    }
    // Only people on the owner's team (an accepted request, or already working on
    // one of the owner's properties) may be given a property.
    const newIds = ids.filter((id) => !retainedIds.has(id));
    const teamOwners = (Array.isArray(ownerId) ? ownerId : [ownerId]).filter(Boolean);
    if (teamOwners.length > 0 && newIds.length > 0) {
      const teamIds = new Set(
        (await Promise.all(teamOwners.map((o) => getStaffIdsForOwner(o, team.role)))).flat(),
      );
      if (newIds.some((id) => !teamIds.has(id))) {
        return `Only ${team.role}s on the owner's team can be assigned. Send them a team request first.`;
      }
    }
  }

  return null;
}
