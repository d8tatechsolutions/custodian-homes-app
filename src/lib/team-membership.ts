import { getAppUrl } from "@/lib/brand";
import { escapeHtml } from "@/lib/email";
import { getManagedOwnerId } from "@/lib/managed-owner";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { roleRoute } from "@/lib/role-routes";
import { allowSeveralTeamPlaces, isOneTeamIndexError } from "@/lib/team-index";
import {
  getTeamOwnerIds,
  keepCurrentTeamPrivileges,
  maySeveralTeams,
  unionPrivileges,
} from "@/lib/team-privileges";
import { type TeamMemberRole, TeamMembership } from "@/models/TeamMembership";
import { User } from "@/models/User";

/**
 * Team requests (client decision 2026-11-29): an owner's side asks an existing
 * caretaker, agent or custodian to join; nothing on the person's account
 * changes until they accept. A person is on one owner's team at a time, except
 * agents, who may be on several (decision 2026-12-10, `lib/team-privileges`).
 */

export { getTeamOwnerIds } from "@/lib/team-privileges";

export class TeamRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "TeamRequestError";
  }
}

const ROLE_WORD: Record<TeamMemberRole, string> = {
  caretaker: "caretaker",
  custodian: "custodian",
};

function isDuplicateKey(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { code?: number }).code === 11000);
}

/**
 * The owner whose team this person is on: an accepted membership, else their
 * property assignments. An agent on several teams has more than one; this is
 * the oldest. Use `getTeamOwnerIds` when every team matters.
 */
export async function getTeamOwnerId(userId: string): Promise<string> {
  await connectToDatabase();
  const membership = await TeamMembership.findOne({ memberUserId: userId, status: "active" })
    .sort({ createdAt: 1 })
    .select("ownerId")
    .lean<{ ownerId: string } | null>();
  if (membership?.ownerId) return membership.ownerId;
  return getManagedOwnerId(userId);
}

/** People of `role` who accepted a place on `ownerId`'s team. */
export async function getTeamMemberIds(ownerId: string, role: TeamMemberRole): Promise<string[]> {
  if (!ownerId) return [];
  await connectToDatabase();
  const rows = await TeamMembership.find({ ownerId, role, status: "active" })
    .select("memberUserId")
    .lean<{ memberUserId: string }[]>();
  return rows.map((row) => row.memberUserId);
}

async function ownerName(ownerId: string): Promise<string> {
  const owner = await User.findById(ownerId).select("name").lean<{ name?: string } | null>();
  return owner?.name?.trim() || "A property owner";
}

/**
 * Sends a request to an existing, active account. Refuses (409) when the person
 * is already on this team, or on another team unless they are an agent (agents
 * may be on several owners' teams), and is idempotent for a request that is
 * still open.
 */
export async function sendTeamRequest(input: {
  ownerId: string;
  member: { _id?: unknown; name?: string; email?: string; role?: string };
  role: TeamMemberRole;
  privileges: string[];
  invitedName?: string;
  invitedByUserId: string;
}): Promise<{ id: string; alreadyPending: boolean }> {
  await connectToDatabase();
  const memberUserId = String(input.member._id);
  const currentOwners = await getTeamOwnerIds(memberUserId);
  if (currentOwners.includes(input.ownerId)) {
    throw new TeamRequestError("This person is already on your team.", 409);
  }
  const account = await User.findById(memberUserId)
    .select("role staffTitle")
    .lean<{ role?: string; staffTitle?: string } | null>();
  const severalAllowed = input.role === "caretaker" && maySeveralTeams(account);
  if (currentOwners.length > 0 && !severalAllowed) {
    throw new TeamRequestError(
      `This ${ROLE_WORD[input.role]} already works on another owner's team, so they can't join yours.`,
      409,
    );
  }

  const open = await TeamMembership.findOne({
    ownerId: input.ownerId,
    memberUserId,
    status: "pending",
  })
    .select("_id")
    .lean<{ _id: unknown } | null>();
  if (open) return { id: String(open._id), alreadyPending: true };

  let created: { _id: unknown };
  try {
    created = await TeamMembership.create({
      ownerId: input.ownerId,
      memberUserId,
      role: input.role,
      status: "pending",
      privileges: input.role === "caretaker" ? input.privileges : [],
      invitedName: input.invitedName ?? "",
      invitedByUserId: input.invitedByUserId,
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      const again = await TeamMembership.findOne({
        ownerId: input.ownerId,
        memberUserId,
        status: "pending",
      })
        .select("_id")
        .lean<{ _id: unknown } | null>();
      if (again) return { id: String(again._id), alreadyPending: true };
    }
    throw error;
  }

  const id = String(created._id);
  const from = await ownerName(input.ownerId);
  // Members answer from their own dashboard; staff from the one for their role.
  const link = `${input.member.role === "member" ? roleRoute.member : roleRoute[input.role]}#team-requests`;
  await notifyUser(memberUserId, {
    type: "team:request",
    title: "Team request",
    body: `${from} invited you to join their team as a ${ROLE_WORD[input.role]}. Accept or decline from your dashboard.`,
    data: { eventId: `${id}:pending`, teamMembershipId: id },
    link,
    channels: ["in-app", "email"],
    email: {
      subjectPrefix: "You have a team request",
      content: `
        <p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">Hi there,</p>
        <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;"><strong>${escapeHtml(from)}</strong> invited you to join their team as a ${ROLE_WORD[input.role]}. Nothing changes on your account until you accept.</p>
        <p style="text-align: center; margin: 32px 0;"><a href="{{APP_URL}}" style="font-weight: 600;">Review the request</a></p>
      `,
      text: `${from} invited you to join their team as a ${ROLE_WORD[input.role]}. Review it at ${getAppUrl()}${link}`,
      linkUrl: `${getAppUrl()}${link}`,
    },
    localize: (t) => {
      const role = t(ROLE_WORD[input.role]);
      return {
        title: t("Team request"),
        body: t(
          "{from} invited you to join their team as a {role}. Accept or decline from your dashboard.",
          {
            from,
            role,
          },
        ),
        email: {
          subjectPrefix: t("You have a team request"),
          content: `
        <p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">${escapeHtml(t("Hi there,"))}</p>
        <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${t("{from} invited you to join their team as a {role}. Nothing changes on your account until you accept.", { from: `<strong>${escapeHtml(from)}</strong>`, role: escapeHtml(role) })}</p>
        <p style="text-align: center; margin: 32px 0;"><a href="{{APP_URL}}" style="font-weight: 600;">${escapeHtml(t("Review the request"))}</a></p>
      `,
          text: `${t("{from} invited you to join their team as a {role}. Nothing changes on your account until you accept.", { from, role })} ${t("Review the request")}: ${getAppUrl()}${link}`,
        },
      };
    },
  });
  return { id, alreadyPending: false };
}

/**
 * Records a member whose account the invitation itself created (or re-sent the
 * activation link to): activating the account is the acceptance.
 */
export async function addInvitedMember(input: {
  ownerId: string;
  memberUserId: string;
  role: TeamMemberRole;
  privileges: string[];
  invitedByUserId: string;
}): Promise<void> {
  await connectToDatabase();
  try {
    await TeamMembership.updateOne(
      { memberUserId: input.memberUserId, status: "active" },
      {
        $setOnInsert: {
          ownerId: input.ownerId,
          memberUserId: input.memberUserId,
          role: input.role,
          status: "active",
          privileges: input.role === "caretaker" ? input.privileges : [],
          invitedByUserId: input.invitedByUserId,
          respondedAt: new Date(),
        },
      },
      { upsert: true },
    );
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
}

interface MembershipRow {
  _id: unknown;
  ownerId: string;
  memberUserId: string;
  role: TeamMemberRole;
  status: string;
  privileges?: string[];
  invitedName?: string;
  invitedByUserId: string;
}

async function loadPendingFor(id: string, memberUserId: string): Promise<MembershipRow> {
  const row = await TeamMembership.findOne({
    _id: id,
    memberUserId,
    status: "pending",
  }).lean<MembershipRow | null>();
  if (!row) throw new TeamRequestError("This request is no longer open.", 404);
  return row;
}

async function notifyDecision(row: MembershipRow, accepted: boolean, memberName: string) {
  const id = String(row._id);
  const status = accepted ? "accepted" : "declined";
  const recipients = new Set([row.ownerId, row.invitedByUserId].filter(Boolean));
  for (const recipient of recipients) {
    const recipientUser = await User.findById(recipient)
      .select("role")
      .lean<{ role?: string } | null>();
    const teamPath =
      recipientUser?.role === "custodian" ? "/dashboard/custodian/team" : "/dashboard/admin/team";
    await notifyUser(recipient, {
      type: "team:request-decided",
      title: accepted ? "Team request accepted" : "Team request declined",
      body: accepted
        ? `${memberName} accepted and is now on your team.`
        : `${memberName} declined your team request.`,
      localize: (t) => ({
        title: t(accepted ? "Team request accepted" : "Team request declined"),
        body: t(
          accepted
            ? "{name} accepted and is now on your team."
            : "{name} declined your team request.",
          { name: memberName },
        ),
      }),
      data: { eventId: `${id}:${status}`, teamMembershipId: id },
      link: teamPath,
      channels: ["in-app"],
    });
  }
}

/** The invited person accepts: they join the team and the requested privileges apply. */
export async function acceptTeamRequest(id: string, memberUserId: string): Promise<void> {
  await connectToDatabase();
  const row = await loadPendingFor(id, memberUserId);
  const member = await User.findById(memberUserId).select("name role staffTitle privileges").lean<{
    name?: string;
    role?: string;
    staffTitle?: string;
    privileges?: string[];
  } | null>();
  if (!member || (member.role !== row.role && member.role !== "member")) {
    throw new TeamRequestError("This request is no longer open.", 404);
  }
  const currentOwners = await getTeamOwnerIds(memberUserId);
  const currentOwner = currentOwners.includes(row.ownerId) ? row.ownerId : (currentOwners[0] ?? "");
  // Agents may join several owners' teams (decision 2026-12-10); everyone else one.
  const joinsAnother =
    currentOwners.length > 0 &&
    !currentOwners.includes(row.ownerId) &&
    row.role === "caretaker" &&
    maySeveralTeams(member);
  if (currentOwner && currentOwner !== row.ownerId && !joinsAnother) {
    throw new TeamRequestError(
      "You already work on another owner's team. Ask them to remove you before joining a new one.",
      409,
    );
  }
  // Each current owner keeps the switches they set before a second team arrives.
  if (joinsAnother) {
    // An older deployment may have brought back the one-team index (lib/team-index).
    await allowSeveralTeamPlaces();
    await keepCurrentTeamPrivileges(memberUserId, member.privileges ?? []);
  }

  const activate = async () => {
    const result = await TeamMembership.updateOne(
      { _id: row._id, status: "pending" },
      { $set: { status: "active", respondedAt: new Date() } },
    );
    if (result.modifiedCount === 0)
      throw new TeamRequestError("This request is no longer open.", 404);
  };
  try {
    try {
      await activate();
    } catch (error) {
      // The old one-team index refused an agent's second place: repair, try once more.
      if (!(joinsAnother && isOneTeamIndexError(error))) throw error;
      await allowSeveralTeamPlaces({ force: true });
      await activate();
    }
  } catch (error) {
    if (isDuplicateKey(error)) {
      // Already active somewhere (or on this team through an earlier request).
      await TeamMembership.updateOne(
        { _id: row._id, status: "pending" },
        { $set: { status: "cancelled", respondedAt: new Date() } },
      );
      if (currentOwner === row.ownerId) return;
      throw new TeamRequestError(
        "You already work on another owner's team. Ask them to remove you before joining a new one.",
        409,
      );
    }
    throw error;
  }

  const update: Record<string, unknown> = {};
  // A member who accepts takes the team role (decision 2026-12-03).
  if (member.role === "member") update.role = row.role;
  if (row.role === "caretaker") {
    // On several teams the account holds every team's switches (they only
    // decide which buttons show); each property uses its own team's.
    update.privileges = joinsAnother
      ? unionPrivileges(
          await TeamMembership.find({ memberUserId, status: "active" })
            .select("privileges")
            .lean<{ privileges?: string[] }[]>(),
        )
      : (row.privileges ?? []);
  }
  if (!member.name?.trim() && row.invitedName) update.name = row.invitedName;
  if (Object.keys(update).length > 0) {
    await User.updateOne({ _id: memberUserId }, { $set: update });
  }
  await notifyDecision(row, true, member.name?.trim() || row.invitedName || "Your new team member");
}

export async function declineTeamRequest(id: string, memberUserId: string): Promise<void> {
  await connectToDatabase();
  const row = await loadPendingFor(id, memberUserId);
  await TeamMembership.updateOne(
    { _id: row._id, status: "pending" },
    { $set: { status: "declined", respondedAt: new Date() } },
  );
  const member = await User.findById(memberUserId).select("name").lean<{ name?: string } | null>();
  await notifyDecision(row, false, member?.name?.trim() || "The person");
}

/** The owner (or the custodian who sent it for that owner) withdraws an open request. */
export async function cancelTeamRequest(id: string, ownerId: string): Promise<void> {
  await connectToDatabase();
  const result = await TeamMembership.updateOne(
    { _id: id, ownerId, status: "pending" },
    { $set: { status: "cancelled", respondedAt: new Date() } },
  );
  if (result.modifiedCount === 0)
    throw new TeamRequestError("This request is no longer open.", 404);
}
