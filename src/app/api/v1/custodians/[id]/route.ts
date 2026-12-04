import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { CUSTODIAN_PRIVILEGES, getAdminAssignmentScope } from "@/lib/permissions";
import { endTeamPlace } from "@/lib/team-leave";
import { getTeamOwnerId, TeamRequestError } from "@/lib/team-membership";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const custodianUpdateSchema = z.object({
  name: z.string().max(120).trim().min(1).optional(),
  phone: z.string().trim().optional(),
  privileges: z.array(z.enum(CUSTODIAN_PRIVILEGES)).optional(),
});

async function loadActorAndCustodian(request: NextRequest, id: string) {
  const auth = await authenticateSession(request);
  if (!auth) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };

  await connectToDatabase();
  const actor = await User.findById(auth.userId).select("role isActive").lean();
  if (!actor?.isActive) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (actor.role !== "system-admin" && actor.role !== "admin") {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  const custodian = await User.findOne({ _id: id, role: "custodian" });
  if (!custodian) {
    return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  }
  if (actor.role === "admin") {
    const scope = await getAdminAssignmentScope(String(actor._id), "custodian:manage" as never);
    const assignedProperties = scope.assignedPropertyIds.length
      ? await Property.find({ _id: { $in: scope.assignedPropertyIds } })
          .select("ownerId")
          .lean()
      : [];
    const allowedOwners = new Set(assignedProperties.map((property) => String(property.ownerId)));
    const custodianManaged = await getTeamOwnerId(String(custodian._id));
    if (custodianManaged !== String(actor._id) && !allowedOwners.has(custodianManaged)) {
      return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
    }
  } else if (actor.role !== "system-admin") {
    const custodianManaged = await getTeamOwnerId(String(custodian._id));
    if (custodianManaged !== String(actor._id)) {
      return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
    }
  }

  return { actor, custodian };
}

/** Update a custodian's profile details. */
export async function PATCH(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }
  const result = await loadActorAndCustodian(request, id);
  if (result.error) return result.error;
  const { actor, custodian } = result;

  const body = await readJsonBody(request);
  const parsed = custodianUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid custodian payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const before = {
    name: custodian.name,
    phone: custodian.phone ?? "",
    privileges: custodian.privileges ?? [],
  };
  if (parsed.data.name !== undefined) custodian.name = parsed.data.name;
  if (parsed.data.phone !== undefined) custodian.phone = parsed.data.phone;
  if (parsed.data.privileges !== undefined) {
    custodian.privileges = parsed.data.privileges;
  }
  await custodian.save();

  await writeAuditEvent({
    actor: { userId: String(actor._id), role: actor.role },
    action: "custodian.updated",
    entityType: "user",
    entityId: id,
    before,
    after: {
      name: custodian.name,
      phone: custodian.phone ?? "",
      privileges: custodian.privileges ?? [],
    },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  });

  return NextResponse.json({
    data: {
      id: String(custodian._id),
      name: custodian.name,
      email: custodian.email,
      phone: custodian.phone ?? "",
      managedByOwnerId: await getTeamOwnerId(String(custodian._id)),
      privileges: custodian.privileges ?? [],
      userCode: custodian.userCode ?? "",
    },
  });
}

/**
 * Revoke a custodian's access. The account is retained (for audit/history) but
 * unlinked from the owner and deactivated.
 */
export async function DELETE(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }
  const result = await loadActorAndCustodian(request, id);
  if (result.error) return result.error;
  const { actor, custodian } = result;

  // Owners remove the custodian from their team; the account stays active (it
  // is the custodian's own login). Only platform admins switch accounts off.
  if (actor.role === "admin") {
    try {
      const outcome = await endTeamPlace({
        ownerId: String(actor._id),
        memberUserId: id,
        byUserId: String(actor._id),
        reason: "removed",
      });
      await writeAuditEvent({
        actor: { userId: String(actor._id), role: actor.role },
        action: "team.member-removed",
        entityType: "user",
        entityId: id,
        after: outcome as unknown as Record<string, unknown>,
        request: {
          ip: request.headers.get("x-forwarded-for"),
          userAgent: request.headers.get("user-agent"),
        },
      }).catch(() => undefined);
      return NextResponse.json({ data: { _id: id, removedFromTeam: true } });
    } catch (error) {
      if (error instanceof TeamRequestError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }
  }

  const before = { isActive: true };
  custodian.isActive = false;
  await custodian.save();

  await writeAuditEvent({
    actor: { userId: String(actor._id), role: actor.role },
    action: "custodian.revoked",
    entityType: "user",
    entityId: id,
    before,
    after: { isActive: false },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  });

  return NextResponse.json({ data: { _id: id } });
}
