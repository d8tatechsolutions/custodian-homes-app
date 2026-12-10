import { ownerFallbackAssignee } from "@/lib/maintenance/assignee";
import { getStaffIdsForOwner } from "@/lib/managed-owner";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { roleRoute } from "@/lib/role-routes";
import { TeamRequestError } from "@/lib/team-membership";
import { teamPropertyIds, unionPrivileges } from "@/lib/team-privileges";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { Task } from "@/models/Task";
import { TeamMembership } from "@/models/TeamMembership";
import { User } from "@/models/User";

/** Task statuses that are finished and stay as history. */
const FINISHED_TASK_STATUSES = ["done", "cancelled"];

export interface TeamExitResult {
  propertiesEnded: number;
  tasksMoved: number;
}

/**
 * Ends a person's place on an owner's team (client decisions 2026-11-29):
 * - every assignment on that owner's properties (and the properties the owner
 *   runs as an appointed manager) ends, so all access there ends;
 * - their open tasks on those properties follow the owner-fallback rule (to the
 *   owner when no other caretaker, agent or custodian covers the property,
 *   otherwise unassigned for the remaining team); finished tasks stay;
 * - privileges and the agent title the owner gave them are cleared; an agent
 *   still on other owners' teams (decision 2026-12-10) keeps the title and the
 *   switches those owners set;
 * - their account stays active, so they can join another owner's team.
 */
export async function endTeamPlace(input: {
  ownerId: string;
  memberUserId: string;
  byUserId: string;
  reason: "left" | "removed";
}): Promise<TeamExitResult> {
  await connectToDatabase();
  const { ownerId, memberUserId } = input;
  if (!ownerId || ownerId === memberUserId) {
    throw new TeamRequestError("This person is not on that team.", 404);
  }

  const member = await User.findById(memberUserId)
    .select("name role")
    .lean<{ name?: string; role?: string } | null>();
  if (!member || (member.role !== "caretaker" && member.role !== "custodian")) {
    throw new TeamRequestError("This person is not on that team.", 404);
  }
  const team = new Set(await getStaffIdsForOwner(ownerId, member.role));
  if (!team.has(memberUserId)) {
    throw new TeamRequestError("This person is not on that team.", 404);
  }

  const now = new Date();
  const propertyIds = await teamPropertyIds(ownerId);

  const revoked = propertyIds.length
    ? await ManagementAssignment.updateMany(
        {
          principalUserId: memberUserId,
          propertyId: { $in: propertyIds },
          status: { $in: ["active", "pending", "suspended"] },
        },
        {
          $set: {
            status: "revoked",
            revokedByUserId: input.byUserId,
            revokedAt: now,
            reason: input.reason === "left" ? "Left the team" : "Removed from the team",
          },
        },
      )
    : { modifiedCount: 0 };

  await TeamMembership.updateMany(
    { ownerId, memberUserId, status: "active" },
    { $set: { status: "removed", respondedAt: now } },
  );
  const remaining = await TeamMembership.find({ memberUserId, status: "active" })
    .select("privileges")
    .lean<{ privileges?: string[] }[]>();
  if (remaining.length > 0) {
    // Still on other teams: keep the title and those owners' switches.
    await User.updateOne(
      { _id: memberUserId },
      {
        $set: {
          privileges:
            remaining.length === 1 ? (remaining[0]?.privileges ?? []) : unionPrivileges(remaining),
        },
      },
    );
  } else {
    await User.updateOne(
      { _id: memberUserId },
      { $set: { privileges: [], ...(member.role === "caretaker" ? { staffTitle: "" } : {}) } },
    );
  }

  // Open tasks follow the owner-fallback rule now that the person is gone.
  let tasksMoved = 0;
  if (propertyIds.length) {
    const open = await Task.find({
      propertyId: { $in: propertyIds },
      assignedTo: memberUserId,
      status: { $nin: FINISHED_TASK_STATUSES },
    })
      .select("_id propertyId ownerId")
      .lean<{ _id: unknown; propertyId: string; ownerId?: string }[]>();
    for (const task of open) {
      const fallback = await ownerFallbackAssignee(task.propertyId, task.ownerId || ownerId, now);
      await Task.updateOne(
        { _id: task._id, assignedTo: memberUserId },
        {
          $set: fallback
            ? {
                assignee: fallback.assignee,
                assignedTo: fallback.assignedTo,
                assignedToName: fallback.assignedToName,
              }
            : { assignee: null, assignedTo: "", assignedToName: "" },
        },
      );
      tasksMoved += 1;
    }
  }

  const name = member.name?.trim() || "A team member";
  if (input.reason === "left") {
    await notifyUser(ownerId, {
      type: "team:membership-ended",
      title: "Someone left your team",
      body: `${name} left your team. Their open tasks went back to you or the property's team.`,
      localize: (t) => ({
        title: t("Someone left your team"),
        body: t(
          "{name} left your team. Their open tasks went back to you or the property's team.",
          {
            name,
          },
        ),
      }),
      data: { eventId: `${memberUserId}:${now.getTime()}:left` },
      link: "/dashboard/admin/team",
      channels: ["in-app"],
    });
  } else {
    await notifyUser(memberUserId, {
      type: "team:membership-ended",
      title: "Removed from a team",
      body: "You were removed from an owner's team. You no longer have access to their properties.",
      localize: (t) => ({
        title: t("Removed from a team"),
        body: t(
          "You were removed from an owner's team. You no longer have access to their properties.",
        ),
      }),
      data: { eventId: `${memberUserId}:${now.getTime()}:removed` },
      link: roleRoute[member.role],
      channels: ["in-app"],
    });
  }

  return { propertiesEnded: revoked.modifiedCount ?? 0, tasksMoved };
}
