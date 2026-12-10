import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { settleAccountRole } from "@/lib/account-role";
import { writeAuditEvent } from "@/lib/audit";
import { connectToDatabase } from "@/lib/mongoose";
import { asSoftDeleteModel } from "@/lib/mongoose-soft-delete";
import { getTenantScope, requirePermission, tenantMatchesScope } from "@/lib/permissions";
import { isValidMobile } from "@/lib/phone";
import { normalizeContactEmail, normalizeContactPhone } from "@/lib/user-identity";
import { Property } from "@/models/Property";
import { TENANT_SAFE_FIELDS, Tenant } from "@/models/Tenant";

const tenantUpdate = z.object({
  name: z.string().max(120).trim().min(1).optional(),
  email: z.string().trim().toLowerCase().email().or(z.literal("")).optional(),
  phone: z.string().optional(),
  type: z.enum(["residential", "commercial", "owning"]).optional(),
  notes: z.string().max(2000).optional(),
  status: z.enum(["active", "pending", "rejected"]).optional(),
  propertyId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .optional(),
});

async function loadScopedTenant(request: NextRequest, id: string) {
  const scope = await getTenantScope(request);
  if (scope instanceof NextResponse) return scope;

  await connectToDatabase();
  const tenant = await Tenant.findById(id).select(TENANT_SAFE_FIELDS).lean();
  if (!tenant || !tenantMatchesScope(tenant, scope)) {
    return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
  }
  return { tenant, scope };
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid tenant id" }, { status: 400 });
  }

  const authError = await requirePermission(request, "tenant:manage");
  if (authError) return authError;

  const scoped = await loadScopedTenant(request, id);
  if (scoped instanceof NextResponse) return scoped;

  return NextResponse.json({ data: scoped.tenant });
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid tenant id" }, { status: 400 });
  }

  const authError = await requirePermission(request, "tenant:manage");
  if (authError) return authError;

  const scoped = await loadScopedTenant(request, id);
  if (scoped instanceof NextResponse) return scoped;
  const { tenant, scope } = scoped;

  const body = await readJsonBody(request);
  const parsed = tenantUpdate.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid tenant payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const updateData: Record<string, unknown> = {};

  const nextEmail =
    parsed.data.email !== undefined
      ? normalizeContactEmail(parsed.data.email)
      : normalizeContactEmail(tenant.email);
  const nextPhone =
    parsed.data.phone !== undefined
      ? normalizeContactPhone(parsed.data.phone)
      : normalizeContactPhone(tenant.phone);
  // A tenant without an account may have no contact details at all.
  if (!nextEmail && !nextPhone && !(tenant as { noAccount?: boolean }).noAccount) {
    return NextResponse.json({ error: "Email or phone is required" }, { status: 400 });
  }
  // A changed number must be a real mobile (decision 2026-12-05); one saved
  // before the stricter check stays as it is until someone changes it.
  const phoneChanged = nextPhone !== normalizeContactPhone(tenant.phone);
  if (parsed.data.phone?.trim() && (!nextPhone || (phoneChanged && !isValidMobile(nextPhone)))) {
    return NextResponse.json(
      { error: "Enter a valid mobile number with its country code" },
      { status: 400 },
    );
  }

  if (parsed.data.name !== undefined) updateData.name = parsed.data.name;
  if (parsed.data.email !== undefined) updateData.email = nextEmail;
  if (parsed.data.phone !== undefined) updateData.phone = nextPhone;
  if (parsed.data.type !== undefined) updateData.type = parsed.data.type;
  if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes;

  if (parsed.data.status !== undefined) {
    if (scope.role === "caretaker") {
      return NextResponse.json({ error: "Caretakers cannot set tenant status" }, { status: 403 });
    }
    updateData.status = parsed.data.status;
    if (parsed.data.status !== tenant.status) {
      updateData.joinedAt = parsed.data.status === "active" ? new Date() : null;
    }
  }

  if (parsed.data.propertyId !== undefined) {
    const newProperty = await Property.findById(parsed.data.propertyId).lean();
    if (!newProperty) {
      return NextResponse.json({ error: "Property not found" }, { status: 422 });
    }
    if (
      scope.role === "caretaker" &&
      (!scope.assignedPropertyIds?.includes(parsed.data.propertyId) ||
        !scope.managedOwnerIds.includes(newProperty.ownerId))
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (scope.role === "admin" && !scope.assignedPropertyIds?.includes(parsed.data.propertyId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    updateData.propertyId = parsed.data.propertyId;
    updateData.ownerId = newProperty.ownerId;
  }

  const nextPropertyId = parsed.data.propertyId ?? tenant.propertyId;
  if (
    (nextEmail || nextPhone) &&
    (nextEmail !== normalizeContactEmail(tenant.email) ||
      nextPhone !== normalizeContactPhone(tenant.phone) ||
      nextPropertyId !== tenant.propertyId)
  ) {
    const duplicateQuery: Record<string, unknown> = { propertyId: nextPropertyId };
    if (nextEmail && nextPhone) {
      duplicateQuery.$or = [{ email: nextEmail }, { phone: nextPhone }];
    } else if (nextEmail) {
      duplicateQuery.email = nextEmail;
    } else {
      duplicateQuery.phone = nextPhone;
    }
    const duplicate = await Tenant.findOne(duplicateQuery).select("_id").lean();
    if (duplicate && String(duplicate._id) !== id) {
      return NextResponse.json(
        { error: "A tenant with this email or phone already exists on this property" },
        { status: 409 },
      );
    }
  }

  const updated = await Tenant.findOneAndUpdate({ _id: id }, updateData, {
    returnDocument: "after",
    runValidators: true,
  })
    .select(TENANT_SAFE_FIELDS)
    .lean();
  if (!updated) {
    return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
  }

  const before: Record<string, unknown> = {};
  for (const key of Object.keys(updateData)) {
    before[key] = (tenant as Record<string, unknown>)[key] ?? null;
  }
  await writeAuditEvent({
    actor: { userId: scope.userId, role: scope.role },
    action: "tenant.updated",
    entityType: "tenant",
    entityId: id,
    scope: { propertyId: tenant.propertyId },
    before,
    after: updateData,
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  });

  return NextResponse.json({ data: updated });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid tenant id" }, { status: 400 });
  }

  const authError = await requirePermission(request, "tenant:manage");
  if (authError) return authError;

  const scoped = await loadScopedTenant(request, id);
  if (scoped instanceof NextResponse) return scoped;
  const { tenant, scope } = scoped;

  await asSoftDeleteModel(Tenant).softDeleteById(id);
  if (tenant.userId) await settleAccountRole(String(tenant.userId));

  await writeAuditEvent({
    actor: { userId: scope.userId, role: scope.role },
    action: "tenant.deleted",
    entityType: "tenant",
    entityId: id,
    scope: { propertyId: tenant.propertyId },
    before: { status: tenant.status },
    after: { deleted: true },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  });

  return NextResponse.json({ message: "Tenant deleted" });
}
