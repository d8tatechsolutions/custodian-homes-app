import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { sendInviteEmail } from "@/lib/email";
import { languageFromCookieHeader } from "@/lib/i18n";
import { hashLinkToken } from "@/lib/link-tokens";
import { getStaffIdsForOwner } from "@/lib/managed-owner";
import { maskEmail } from "@/lib/mask-email";
import { connectToDatabase } from "@/lib/mongoose";
import { CARETAKER_PRIVILEGES, getAdminAssignmentScope } from "@/lib/permissions";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import {
  addInvitedMember,
  getTeamOwnerId,
  sendTeamRequest,
  TeamRequestError,
} from "@/lib/team-membership";
import { teamPrivilegesFor, teamPropertyIds } from "@/lib/team-privileges";
import { withUserCodeRetry } from "@/lib/user-code";
import { createPhoneOnlyAccount, resolveUserByContact } from "@/lib/user-identity";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { ManagerAppointment } from "@/models/ManagerAppointment";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

const INVITE_EMAIL_WARNING =
  "Account created, but the invitation email could not be sent. Contact support.";

const caretakerInviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().optional(),
    name: z.string().max(120).trim().min(1).optional(),
    phone: z.string().optional(),
    privileges: z.array(z.enum(CARETAKER_PRIVILEGES)).optional(),
    // Only meaningful for system-admin invites (bind to a specific owner).
    ownerId: z.string().trim().optional(),
  })
  .refine((data) => data.email || data.phone, "Email or phone is required");

function readUserCode(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const code = (value as Record<string, unknown>).userCode;
  return typeof code === "string" ? code : "";
}

export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const user = await User.findById(auth.userId).select("-passwordHash").lean();
  if (!user?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!["admin", "custodian", "system-admin"].includes(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const ownerIdParam = request.nextUrl.searchParams.get("ownerId");
  const forPropertyAssignment =
    request.nextUrl.searchParams.get("forPropertyAssignment") === "true";
  const filter: Record<string, unknown> = {
    role: "caretaker",
    ...(forPropertyAssignment ? { isActive: { $ne: false }, isVerified: { $ne: false } } : {}),
  };

  // Determine the owner scope the caller may see.
  let allowedOwnerIds: string[] = [];
  if (user.role === "system-admin") {
    if (ownerIdParam) allowedOwnerIds = [ownerIdParam];
  } else if (user.role === "custodian") {
    const managed = await getTeamOwnerId(String(user._id));
    if (ownerIdParam && ownerIdParam !== managed) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    allowedOwnerIds = managed ? [managed] : [];
  } else {
    // An owner on their own portfolio. A property manager may also see the team
    // of an owner whose property they run (decision 2026-12-03).
    const self = String(user._id);
    if (ownerIdParam && ownerIdParam !== self) {
      const manages = await ManagerAppointment.exists({
        managerUserId: self,
        ownerId: ownerIdParam,
        status: "active",
      });
      if (!manages) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      allowedOwnerIds = [self, ownerIdParam];
    } else {
      allowedOwnerIds = [self];
    }
  }

  // Derive the caretaker ids bound to the allowed owners via assignments.
  let allowedCaretakerIds: string[] | null = null;
  if (allowedOwnerIds.length > 0) {
    const ids = await Promise.all(allowedOwnerIds.map((o) => getStaffIdsForOwner(o, "caretaker")));
    allowedCaretakerIds = [...new Set(ids.flat())];
    if (allowedCaretakerIds.length > 0) {
      filter._id = { $in: allowedCaretakerIds };
    } else if (allowedOwnerIds.length > 0) {
      // No assignments yet -> empty result (assignment-only).
      filter._id = { $in: [] };
    }
  }

  const caretakers = await User.find(filter)
    .select(forPropertyAssignment ? "name" : "name email phone privileges userCode staffTitle")
    .sort({ name: 1 })
    .lean();

  // Property counts derived from active assignments, on the listed owners'
  // properties only: an agent on several teams (decision 2026-12-10) shows each
  // owner nothing of the others.
  const caretakerIds = caretakers.map((c) => String(c._id));
  const ownerPropertyIds =
    allowedOwnerIds.length > 0
      ? [...new Set((await Promise.all(allowedOwnerIds.map(teamPropertyIds))).flat())]
      : null;
  const ownerPrivileges = forPropertyAssignment
    ? new Map<string, string[]>()
    : await teamPrivilegesFor(caretakerIds, allowedOwnerIds);
  let counts: Array<{ _id: string; count: number }> = [];
  if (caretakerIds.length > 0) {
    counts = await ManagementAssignment.aggregate<{ _id: string; count: number }>([
      {
        $match: {
          principalUserId: { $in: caretakerIds },
          accessRole: "caretaker",
          status: "active",
          ...(ownerPropertyIds ? { propertyId: { $in: ownerPropertyIds } } : {}),
        },
      },
      { $group: { _id: "$principalUserId", count: { $sum: 1 } } },
    ]);
  }

  const countByCaretaker = new Map(counts.map((c) => [String(c._id), c.count]));
  const data = caretakers.map((c) => ({
    id: String(c._id),
    name: c.name,
    email: forPropertyAssignment ? undefined : c.email,
    phone: forPropertyAssignment ? "" : (c.phone ?? ""),
    managedByOwnerId: forPropertyAssignment ? "" : (allowedOwnerIds[0] ?? ""),
    privileges: forPropertyAssignment
      ? []
      : (ownerPrivileges.get(String(c._id)) ?? c.privileges ?? []),
    userCode: forPropertyAssignment ? undefined : (c.userCode ?? ""),
    propertyCount: countByCaretaker.get(String(c._id)) ?? 0,
    staffTitle: forPropertyAssignment ? "" : (c.staffTitle ?? ""),
  }));

  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const actor = await User.findById(auth.userId).select("-passwordHash").lean();
  if (!actor?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (actor.role !== "custodian" && actor.role !== "system-admin" && actor.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await readJsonBody(request);
  const parsed = caretakerInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid caretaker payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  let boundOwnerId = "";
  if (actor.role === "custodian") {
    boundOwnerId = await getTeamOwnerId(String(actor._id));
    if (!boundOwnerId) {
      return NextResponse.json({ error: "Custodian is not assigned to an owner" }, { status: 403 });
    }
  } else {
    const actorId = String(actor._id);
    // An owner (admin role) invites to their own team unless they name another
    // owner they manage, mirroring the team-member lookup.
    boundOwnerId = parsed.data.ownerId || (actor.role === "admin" ? actorId : "");
    if (!boundOwnerId) {
      return NextResponse.json(
        { error: "ownerId is required when inviting a caretaker as system-admin" },
        { status: 400 },
      );
    }
    const owner = await User.findOne({ _id: boundOwnerId, role: "admin", isActive: true })
      .select("_id")
      .lean();
    if (!owner) {
      return NextResponse.json(
        { error: "ownerId must reference an active admin" },
        { status: 400 },
      );
    }
    if (actor.role === "admin" && boundOwnerId !== actorId) {
      const scope = await getAdminAssignmentScope(actorId, "property:read" as never);
      const assignedProperties = scope.assignedPropertyIds.length
        ? await Property.find({ _id: { $in: scope.assignedPropertyIds } })
            .select("ownerId")
            .lean()
        : [];
      const allowedOwners = new Set(assignedProperties.map((property) => String(property.ownerId)));
      if (!allowedOwners.has(boundOwnerId)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }
  }

  const identity = await resolveUserByContact({
    email: parsed.data.email,
    phone: parsed.data.phone,
  });
  if (!identity.ok) {
    return NextResponse.json(
      { error: identity.message },
      { status: identity.kind === "identity-conflict" ? 409 : 400 },
    );
  }

  const { email, phone, user: existing } = identity;
  const privileges = [...new Set(parsed.data.privileges ?? [])];
  const displayName = parsed.data.name ?? existing?.name ?? email ?? phone;

  const audit = (action: string, entityId: string, after: Record<string, unknown>) =>
    writeAuditEvent({
      actor: { userId: String(actor._id), role: actor.role },
      action,
      entityType: "user",
      entityId,
      after,
      request: {
        ip: request.headers.get("x-forwarded-for"),
        userAgent: request.headers.get("user-agent"),
      },
    });

  if (existing) {
    // A member can be asked to join too: accepting makes them a caretaker
    // (decision 2026-12-03).
    if (existing.role !== "caretaker" && existing.role !== "member") {
      return NextResponse.json(
        { error: "Contact is already registered to a non-caretaker account" },
        { status: 409 },
      );
    }
    if (
      existing.role === "member" &&
      (existing.isActive === false || existing.isVerified === false)
    ) {
      return NextResponse.json(
        { error: "This person's account isn't confirmed yet. Ask them to confirm it first." },
        { status: 409 },
      );
    }
    const active = existing.isActive !== false && existing.isVerified !== false;
    if (!active && !email) {
      return NextResponse.json(
        { error: "This phone belongs to an inactive account" },
        { status: 409 },
      );
    }

    if (active) {
      // An existing account gets a team request: nothing on it changes until the
      // person accepts (client decision 2026-11-29).
      let request: { id: string; alreadyPending: boolean };
      try {
        request = await sendTeamRequest({
          ownerId: boundOwnerId,
          member: existing,
          role: "caretaker",
          privileges,
          invitedName: parsed.data.name,
          invitedByUserId: String(actor._id),
        });
      } catch (error) {
        if (error instanceof TeamRequestError) {
          return NextResponse.json({ error: error.message }, { status: error.status });
        }
        throw error;
      }
      if (!request.alreadyPending) {
        await audit("caretaker.team-requested", String(existing._id), {
          managedByOwnerId: boundOwnerId,
          teamMembershipId: request.id,
          privileges,
        });
      }
      return NextResponse.json(
        {
          requested: true,
          alreadyPending: request.alreadyPending,
          data: { requestId: request.id, id: String(existing._id), name: existing.name },
        },
        { status: request.alreadyPending ? 200 : 201 },
      );
    }

    const boundOwner = await getTeamOwnerId(String(existing._id));
    if (boundOwner !== "" && boundOwner !== boundOwnerId) {
      return NextResponse.json({ error: "Caretaker is bound to another owner" }, { status: 409 });
    }

    const verificationToken = crypto.randomUUID();
    const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await User.updateOne(
      { _id: existing._id },
      {
        $set: {
          email,
          name: displayName,
          phone,
          privileges,
          verificationToken: hashLinkToken(verificationToken),
          verificationTokenExpiry,
        },
      },
    );
    await addInvitedMember({
      ownerId: boundOwnerId,
      memberUserId: String(existing._id),
      role: "caretaker",
      privileges,
      invitedByUserId: String(actor._id),
    });
    const emailSent = await sendInviteEmail(
      email,
      displayName,
      "caretaker",
      verificationToken,
      languageFromCookieHeader(request.headers.get("cookie")),
    );
    if (!emailSent) {
      console.error("[invite] Invitation email could not be sent", {
        role: "caretaker",
        recipient: maskEmail(email),
      });
    }
    await audit("caretaker.invited", String(existing._id), {
      managedByOwnerId: boundOwnerId,
      name: displayName,
      privileges,
    });

    return NextResponse.json(
      {
        invited: true,
        emailSent,
        ...(emailSent ? {} : { warning: INVITE_EMAIL_WARNING }),
        data: {
          id: String(existing._id),
          name: displayName,
          email,
          phone,
          managedByOwnerId: boundOwnerId,
          privileges,
          userCode: readUserCode(existing),
        },
      },
      { status: 201 },
    );
  }

  if (!email) {
    const { user: created, password } = await createPhoneOnlyAccount({
      role: "caretaker",
      name: displayName,
      phone,
      privileges,
    });
    await addInvitedMember({
      ownerId: boundOwnerId,
      memberUserId: String(created._id),
      role: "caretaker",
      privileges,
      invitedByUserId: String(actor._id),
    });
    await audit("caretaker.created", String(created._id), {
      managedByOwnerId: boundOwnerId,
      name: created.name,
      privileges: created.privileges ?? privileges,
    });

    return NextResponse.json(
      {
        created: true,
        password,
        data: {
          id: String(created._id),
          name: created.name,
          email: created.email,
          phone: created.phone,
          managedByOwnerId: boundOwnerId,
          privileges: created.privileges,
          userCode: created.userCode ?? "",
        },
      },
      { status: 201 },
    );
  }

  const randomPassword = crypto.randomBytes(24).toString("base64url").slice(0, 32);
  const passwordHash = await bcrypt.hash(randomPassword, 12);
  const verificationToken = crypto.randomUUID();
  const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

  const created = await withUserCodeRetry((userCode) =>
    User.create({
      email,
      name: displayName,
      phone,
      passwordHash,
      role: "caretaker",
      privileges,
      isActive: false,
      isVerified: false,
      verificationToken: hashLinkToken(verificationToken),
      verificationTokenExpiry,
      userCode,
    }),
  );

  await addInvitedMember({
    ownerId: boundOwnerId,
    memberUserId: String(created._id),
    role: "caretaker",
    privileges,
    invitedByUserId: String(actor._id),
  });
  const emailSent = await sendInviteEmail(
    email,
    created.name,
    "caretaker",
    verificationToken,
    languageFromCookieHeader(request.headers.get("cookie")),
  );
  if (!emailSent) {
    console.error("[invite] Invitation email could not be sent", {
      role: "caretaker",
      recipient: maskEmail(email),
    });
  }
  await audit("caretaker.invited", String(created._id), {
    managedByOwnerId: boundOwnerId,
    name: created.name,
    privileges: created.privileges ?? privileges,
  });

  return NextResponse.json(
    {
      invited: true,
      emailSent,
      ...(emailSent ? {} : { warning: INVITE_EMAIL_WARNING }),
      data: {
        id: String(created._id),
        name: created.name,
        email: created.email,
        phone: created.phone ?? "",
        managedByOwnerId: boundOwnerId,
        privileges: created.privileges,
        userCode: created.userCode ?? "",
      },
    },
    { status: 201 },
  );
}
