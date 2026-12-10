import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { getAdminAssignmentScope } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { getTeamOwnerId } from "@/lib/team-membership";
import { getTeamOwnerIds, maySeveralTeams } from "@/lib/team-privileges";
import { resolveUserByContact } from "@/lib/user-identity";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

const TEAM_ROLES = ["caretaker", "custodian"] as const;
const STAFF_LOOKUP_ROLES = ["admin", "caretaker", "custodian", "system-admin"] as const;

export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limit = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limit instanceof NextResponse) return limit;

  await connectToDatabase();
  const actor = await User.findById(auth.userId).select("-passwordHash").lean();
  if (!actor?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const email = request.nextUrl.searchParams.get("email")?.trim();
  const phone = request.nextUrl.searchParams.get("phone")?.trim();
  const requestedRole = request.nextUrl.searchParams.get("role");
  const ownerId = request.nextUrl.searchParams.get("ownerId")?.trim();
  if (!email && !phone) {
    return NextResponse.json({ error: "Provide an email or phone parameter" }, { status: 400 });
  }

  // With no role/ownerId this is a lightweight contact lookup: any active user
  // may resolve a staff contact, receiving only { id, name, role }.
  const minimalLookup = !requestedRole && !ownerId;
  let portfolioOwnerId: string | undefined;

  if (!minimalLookup) {
    const isOwnerOrAdmin = actor.role === "admin" || actor.role === "system-admin";
    const actorManagedOwnerId =
      actor.role === "custodian" ? await getTeamOwnerId(String(actor._id)) : "";
    const isCustodian = actor.role === "custodian" && Boolean(actorManagedOwnerId);
    const isCaretakerWithTenants =
      actor.role === "caretaker" && (actor.privileges ?? []).includes("manage_tenants");
    if (!isOwnerOrAdmin && !isCustodian && !isCaretakerWithTenants) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (requestedRole && !TEAM_ROLES.includes(requestedRole as (typeof TEAM_ROLES)[number])) {
      return NextResponse.json({ error: "Invalid team role" }, { status: 400 });
    }
    if (
      requestedRole &&
      actor.role !== "custodian" &&
      actor.role !== "admin" &&
      actor.role !== "system-admin"
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (actor.role === "custodian") {
      portfolioOwnerId = actorManagedOwnerId ?? "";
      if (ownerId && ownerId !== portfolioOwnerId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } else if (actor.role === "admin") {
      if (ownerId) {
        const scope = await getAdminAssignmentScope(String(actor._id), "property:read" as never);
        const assignedProperties = scope.assignedPropertyIds.length
          ? await Property.find({ _id: { $in: scope.assignedPropertyIds } })
              .select("ownerId")
              .lean()
          : [];
        const allowedOwners = new Set(
          assignedProperties.map((property) => String(property.ownerId)),
        );
        if (!allowedOwners.has(ownerId)) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 });
        }
        portfolioOwnerId = ownerId;
      } else if (requestedRole) {
        // Converted owners (admin role) act on their own portfolio when no
        // explicit ownerId is supplied, mirroring the retired owner behaviour.
        portfolioOwnerId = String(actor._id);
      }
    } else if (actor.role === "system-admin" && ownerId) {
      const owner = await User.findOne({ _id: ownerId, role: "admin", isActive: true })
        .select("_id")
        .lean();
      if (!owner) {
        return NextResponse.json(
          { error: "ownerId must reference an active owner" },
          { status: 400 },
        );
      }
      portfolioOwnerId = ownerId;
    } else if (requestedRole && actor.role === "system-admin") {
      return NextResponse.json(
        { error: "ownerId is required when checking a team member" },
        { status: 400 },
      );
    }
  }

  const identity = await resolveUserByContact({ email, phone });
  if (!identity.ok) {
    return NextResponse.json(
      { error: identity.message },
      { status: identity.kind === "identity-conflict" ? 409 : 400 },
    );
  }
  const found = identity.user;

  if (minimalLookup) {
    const isStaff =
      found &&
      STAFF_LOOKUP_ROLES.includes(found.role as (typeof STAFF_LOOKUP_ROLES)[number]) &&
      found.isActive !== false;
    const data = isStaff
      ? [
          {
            id: String(found._id ?? found.id ?? ""),
            name: found.name ?? "",
            role: found.role,
          },
        ]
      : [];
    return NextResponse.json({ data });
  }

  // Agents may be on several owners' teams (decision 2026-12-10); others one.
  const foundOwners = found ? await getTeamOwnerIds(String(found._id)) : [];
  const foundAccount = found
    ? await User.findById(String(found._id))
        .select("role staffTitle")
        .lean<{ role?: string; staffTitle?: string } | null>()
    : null;
  const onThisTeam = Boolean(portfolioOwnerId && foundOwners.includes(portfolioOwnerId));
  const onAnotherTeam =
    Boolean(portfolioOwnerId) &&
    foundOwners.some((owner) => owner !== portfolioOwnerId) &&
    !(requestedRole === "caretaker" && maySeveralTeams(foundAccount));
  const foundActive = Boolean(found && found.isActive !== false && found.isVerified !== false);

  const data = found
    ? [
        {
          id: String(found._id ?? found.id ?? ""),
          name: found.name ?? "",
          email: found.email,
          role: found.role,
          isActive: found.isActive !== false,
          hasVerifiedEmail: found.isVerified === true,
          ...(requestedRole
            ? {
                canLink:
                  found.role === requestedRole &&
                  // One owner's team at a time; already on this team needs no request
                  // (an invitee who never activated can still get a fresh link).
                  (!portfolioOwnerId || (onThisTeam ? !foundActive : !onAnotherTeam)) &&
                  (foundActive || Boolean(email)),
                linkReason:
                  found.role !== requestedRole
                    ? "This contact is already registered to a different role."
                    : onThisTeam && foundActive
                      ? "This person is already on your team."
                      : !onThisTeam && onAnotherTeam
                        ? "This person already works on another owner's team, so they can't join yours."
                        : (found.isActive === false || found.isVerified === false) && !email
                          ? "An email address is required to reactivate this account."
                          : undefined,
              }
            : {}),
        },
      ]
    : [];

  return NextResponse.json({ data });
}
