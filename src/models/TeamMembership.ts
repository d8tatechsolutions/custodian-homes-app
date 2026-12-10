import mongoose, { type InferSchemaType, model, Schema } from "mongoose";

export const TEAM_MEMBER_ROLES = ["caretaker", "custodian"] as const;
export type TeamMemberRole = (typeof TEAM_MEMBER_ROLES)[number];

/**
 * pending: sent, waiting for the person to accept or decline.
 * active: on the owner's team. One owner at a time (client decision 2026-11-29),
 *   except agents, who may be on several owners' teams (decision 2026-12-10).
 * declined / cancelled: answered by the person / withdrawn by the owner's side.
 * removed: was a member, taken off the team.
 */
export const TEAM_MEMBERSHIP_STATUSES = [
  "pending",
  "active",
  "declined",
  "cancelled",
  "removed",
] as const;
export type TeamMembershipStatus = (typeof TEAM_MEMBERSHIP_STATUSES)[number];

/**
 * A person's place on an owner's team. Team requests to existing accounts start
 * `pending` and change nothing on the person's account until they accept;
 * accounts created by an invitation start `active` (activating the account is
 * the acceptance).
 */
const teamMembershipSchema = new Schema(
  {
    ownerId: { type: String, required: true },
    memberUserId: { type: String, required: true },
    role: { type: String, enum: [...TEAM_MEMBER_ROLES], required: true },
    status: { type: String, enum: [...TEAM_MEMBERSHIP_STATUSES], default: "pending" },
    /**
     * Caretaker privileges to apply when the request is accepted. For an agent on
     * several teams, this owner's switches (`lib/team-privileges`).
     */
    privileges: { type: [String], default: [] },
    /** Display name the inviter typed, applied on accept only if the account has none. */
    invitedName: { type: String, default: "" },
    invitedByUserId: { type: String, required: true },
    respondedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// At most one active membership per owner and person. "One team at a time"
// for everyone but agents is enforced in `lib/team-membership`; the older
// one-per-person index is dropped by scripts/migrate-team-membership-index.ts.
teamMembershipSchema.index(
  { ownerId: 1, memberUserId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "active" },
    name: "ownerId_1_memberUserId_1_active",
  },
);
// One open request per owner and person.
teamMembershipSchema.index(
  { ownerId: 1, memberUserId: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } },
);
teamMembershipSchema.index({ ownerId: 1, role: 1, status: 1 });
teamMembershipSchema.index({ memberUserId: 1, status: 1, createdAt: -1 });

export type TeamMembershipDocument = InferSchemaType<typeof teamMembershipSchema>;

export const TeamMembership =
  mongoose.models.TeamMembership ||
  model<TeamMembershipDocument>("TeamMembership", teamMembershipSchema);
