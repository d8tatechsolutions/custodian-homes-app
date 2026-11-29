import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import {
  CARETAKER_PRIVILEGES,
  type CaretakerPrivilege,
  getAdminAssignmentScope,
  isPrivilegedCustodian,
} from "@/lib/permissions";
import { syncCaretakerPrivilegeAssignments } from "@/lib/property-staff";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { getTeamOwnerId } from "@/lib/team-membership";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

const privilegeInput = z.object({
  privileges: z.array(z.enum(CARETAKER_PRIVILEGES)),
});

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid caretaker id" }, { status: 400 });
  }

  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const actor = await User.findById(auth.userId).select("-passwordHash").lean();
  if (!actor?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const privilegedCustodian = isPrivilegedCustodian(actor);
  if (actor.role !== "system-admin" && actor.role !== "admin" && !privilegedCustodian) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await readJsonBody(request);
  const parsed = privilegeInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid privileges payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const target = await User.findById(id).select("role privileges").lean();
  if (target?.role !== "caretaker") {
    return NextResponse.json({ error: "Target user is not a caretaker" }, { status: 400 });
  }

  const privileges: CaretakerPrivilege[] = [...new Set(parsed.data.privileges)];
  const update: { privileges: CaretakerPrivilege[] } = { privileges };

  if (actor.role === "admin") {
    const scope = await getAdminAssignmentScope(String(actor._id), "property:read" as never);
    const assignedProperties = scope.assignedPropertyIds.length
      ? await Property.find({ _id: { $in: scope.assignedPropertyIds } })
          .select("ownerId")
          .lean()
      : [];
    const allowedOwners = new Set(assignedProperties.map((property) => String(property.ownerId)));
    const targetManaged = await getTeamOwnerId(id);
    if (targetManaged !== String(actor._id) && !allowedOwners.has(targetManaged)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  if (actor.role === "custodian") {
    const ownerId = await getTeamOwnerId(String(actor._id));
    const targetManaged = await getTeamOwnerId(id);
    if (!ownerId || targetManaged !== ownerId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const updated = await User.findOneAndUpdate({ _id: id }, update, {
    returnDocument: "after",
    runValidators: true,
  })
    .select("name email phone privileges userCode")
    .lean();
  if (!updated) {
    return NextResponse.json({ error: "Caretaker not found" }, { status: 404 });
  }

  await syncCaretakerPrivilegeAssignments(
    id,
    (updated.privileges ?? privileges) as string[],
    String(actor._id),
  );

  await writeAuditEvent({
    actor: { userId: String(actor._id), role: actor.role },
    action: "caretaker.privileges.updated",
    entityType: "user",
    entityId: id,
    before: { privileges: target.privileges ?? [] },
    after: { privileges: updated.privileges ?? privileges },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  });

  return NextResponse.json({
    data: {
      id: String(updated._id),
      name: updated.name,
      email: updated.email,
      phone: updated.phone ?? "",
      managedByOwnerId: await getTeamOwnerId(String(updated._id)),
      privileges: updated.privileges ?? [],
      userCode: updated.userCode ?? "",
    },
  });
}
