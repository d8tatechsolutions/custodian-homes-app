import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { sendInviteEmail } from "@/lib/email";
import { languageFromCookieHeader } from "@/lib/i18n";
import { hashLinkToken } from "@/lib/link-tokens";
import { maskEmail } from "@/lib/mask-email";
import { connectToDatabase } from "@/lib/mongoose";
import { buildPaginationResult, parsePagination } from "@/lib/pagination";
import { getTenantScope, requirePermission } from "@/lib/permissions";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { sendTenancyRequest } from "@/lib/tenancy-requests";
import { withUserCodeRetry } from "@/lib/user-code";
import {
  createPhoneOnlyAccount,
  normalizeContactEmail,
  normalizeContactPhone,
  resolveUserByContact,
} from "@/lib/user-identity";
import { MoveRequest } from "@/models/MoveRequest";
import { Property } from "@/models/Property";
import { TENANT_SAFE_FIELDS, Tenant } from "@/models/Tenant";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

const INVITE_EMAIL_WARNING =
  "Account created, but the invitation email could not be sent. Contact support.";

interface UnitHint {
  _id: string;
  name: string;
  blockName: string;
  propertyId: string;
}

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

/**
 * Attach each tenant's currently-occupied unit and the unit they most
 * recently requested (pending move-in). The `userId` column is selected only
 * to join, then stripped from the response.
 */
async function attachUnitHints<T extends { userId?: string; _id?: unknown }>(rows: T[]) {
  // A tenant without an account occupies units under their record id.
  const occupantOf = (row: T) => (row.userId ? row.userId : String(row._id ?? ""));
  const userIds = [...new Set(rows.map(occupantOf).filter((v): v is string => !!v))];
  const tenantObjectIds = [
    ...new Set(rows.map((r) => String(r._id ?? "")).filter((id) => id && OBJECT_ID.test(id))),
  ];
  const occupiedByUser = new Map<string, UnitHint>();
  const requestedByTenant = new Map<string, string>();
  const nameByUnitId = new Map<string, { name: string; blockName: string }>();

  if (userIds.length > 0 || tenantObjectIds.length > 0) {
    // Newest first; first seen per tenant wins (their latest pending request).
    const moveIns = tenantObjectIds.length
      ? await MoveRequest.find({
          tenantId: { $in: tenantObjectIds },
          type: "move-in",
          status: "pending",
          unitId: { $ne: "" },
        })
          .sort({ createdAt: -1 })
          .select("tenantId unitId")
          .lean()
      : [];
    const moveInUnitIds = moveIns
      .map((m) => String(m.unitId))
      .filter((unitId) => OBJECT_ID.test(unitId));

    const units = await Unit.find({
      $or: [{ tenantId: { $in: userIds } }, { _id: { $in: moveInUnitIds } }],
    })
      .select("tenantId name blockName propertyId")
      .lean();

    for (const unit of units) {
      const hint: UnitHint = {
        _id: String(unit._id),
        name: unit.name,
        blockName: unit.blockName,
        propertyId: String(unit.propertyId),
      };
      // tenantId is now an array; find which of our userIds is in it
      const tenantIds = unit.tenantId as unknown as string[];
      for (const occupant of tenantIds) {
        if (userIds.includes(occupant)) occupiedByUser.set(occupant, hint);
      }
      nameByUnitId.set(String(unit._id), { name: unit.name, blockName: unit.blockName });
    }
    for (const moveIn of moveIns) {
      const tenantId = String(moveIn.tenantId);
      if (!requestedByTenant.has(tenantId)) requestedByTenant.set(tenantId, String(moveIn.unitId));
    }
  }

  return rows.map((row) => {
    const { userId: _userId, ...rest } = row;
    const occupant = occupantOf(row);
    const unit = occupant ? (occupiedByUser.get(occupant) ?? null) : null;
    const tenantId = String(row._id ?? "");
    const requestedUnitId = tenantId ? requestedByTenant.get(tenantId) : undefined;
    const requested = requestedUnitId ? nameByUnitId.get(requestedUnitId) : undefined;
    const requestedUnit = requestedUnitId
      ? {
          _id: requestedUnitId,
          name: requested?.name ?? "",
          blockName: requested?.blockName ?? "",
        }
      : null;
    return { ...rest, unit, requestedUnit };
  });
}

const tenantInput = z
  .object({
    name: z.string().max(120).trim().min(1),
    email: z.string().trim().toLowerCase().email().optional(),
    phone: z.string().optional(),
    propertyId: z.string().regex(/^[0-9a-fA-F]{24}$/),
    type: z.enum(["residential", "commercial", "owning"]).default("residential"),
    status: z.enum(["active", "pending", "rejected"]).optional(),
    notes: z.string().max(2000).optional(),
    /** Doesn't use the platform: no account is made and nothing is sent. */
    noAccount: z.boolean().optional(),
  })
  .refine((data) => data.noAccount || data.email || data.phone, "Email or phone is required");

/**
 * A tenant who doesn't use the platform (decision 2026-12-02): a tenant record
 * only, with contact details optional. Staff place them in a unit, record
 * leases and invoices as usual, and can invite them to the platform later.
 */
async function createTenantWithoutAccount(
  request: NextRequest,
  scope: { userId: string; role: string },
  ownerId: string,
  input: z.infer<typeof tenantInput> & { status: "active" | "pending" | "rejected" },
) {
  const email = normalizeContactEmail(input.email);
  const phone = normalizeContactPhone(input.phone);
  if (input.phone?.trim() && !phone) {
    return NextResponse.json(
      { error: "Enter a valid mobile number with its country code" },
      { status: 400 },
    );
  }
  if (email || phone) {
    const contact: Array<Record<string, string>> = [];
    if (email) contact.push({ email });
    if (phone) contact.push({ phone });
    const duplicate = await Tenant.findOne({ propertyId: input.propertyId, $or: contact })
      .select("_id")
      .lean();
    if (duplicate) {
      return NextResponse.json(
        { error: "A tenant with this email or phone already exists on this property" },
        { status: 409 },
      );
    }
  }

  const tenant = await Tenant.create({
    name: input.name,
    email: email || undefined,
    phone: phone || undefined,
    propertyId: input.propertyId,
    ownerId,
    type: input.type,
    status: input.status,
    joinedAt: input.status === "active" ? new Date() : undefined,
    notes: input.notes,
    userId: "",
    noAccount: true,
  });

  await writeAuditEvent({
    actor: { userId: scope.userId, role: scope.role },
    action: "tenant.created",
    entityType: "tenant",
    entityId: String(tenant._id),
    scope: { propertyId: input.propertyId },
    after: {
      status: input.status,
      propertyId: input.propertyId,
      type: input.type,
      noAccount: true,
    },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  });

  const created = await Tenant.findById(tenant._id).select(TENANT_SAFE_FIELDS).lean();
  return NextResponse.json({ data: created }, { status: 201 });
}

export async function GET(request: NextRequest) {
  const { page, limit } = parsePagination({
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
  });
  const skip = (page - 1) * limit;
  const searchParams = request.nextUrl.searchParams;
  const ownerId = searchParams.get("ownerId");
  const status = searchParams.get("status");
  const propertyId = searchParams.get("propertyId");

  await connectToDatabase();

  const authError = await requirePermission(request, "tenant:manage");
  if (authError) return authError;

  const scope = await getTenantScope(request);
  if (scope instanceof NextResponse) return scope;

  if (ownerId) {
    if (scope.role === "system-admin") {
      scope.filter.ownerId = ownerId;
    } else {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const filter: Record<string, unknown> = { ...scope.filter };
  if (status) filter.status = status;
  if (propertyId) {
    if (scope.role === "admin" && !scope.assignedPropertyIds?.includes(propertyId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    filter.propertyId = propertyId;
  }

  const [rows, total] = await Promise.all([
    Tenant.find(filter)
      .select(`${TENANT_SAFE_FIELDS} userId`)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Tenant.countDocuments(filter),
  ]);

  const enriched = await attachUnitHints(
    rows as Array<Record<string, unknown> & { userId?: string }>,
  );

  return NextResponse.json(buildPaginationResult(enriched, total, page, limit));
}

export async function POST(request: NextRequest) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const authError = await requirePermission(request, "tenant:manage");
  if (authError) return authError;

  const body = await readJsonBody(request);
  const parsed = tenantInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid tenant payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const scope = await getTenantScope(request);
  if (scope instanceof NextResponse) return scope;

  await connectToDatabase();

  const property = await Property.findById(parsed.data.propertyId).lean();
  if (!property) {
    return NextResponse.json({ error: "Property not found" }, { status: 422 });
  }

  if (scope.role === "admin" && !scope.propertyScopeIds?.includes(parsed.data.propertyId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (scope.role === "caretaker" || scope.role === "custodian") {
    const covered = scope.propertyScopeIds?.includes(parsed.data.propertyId) ?? false;
    if (!covered) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const status = scope.role === "caretaker" ? "pending" : (parsed.data.status ?? "pending");

  if (parsed.data.noAccount) {
    return createTenantWithoutAccount(request, scope, property.ownerId, {
      ...parsed.data,
      status: scope.role === "caretaker" ? "pending" : (parsed.data.status ?? "active"),
    });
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

  const { email, phone, user: existingUser } = identity;
  if (existingUser?.role && existingUser.role !== "tenant" && existingUser.role !== "member") {
    return NextResponse.json(
      { error: `This contact already belongs to a ${existingUser.role} account` },
      { status: 409 },
    );
  }

  const duplicateQuery: Record<string, unknown> = { propertyId: parsed.data.propertyId };
  if (email && phone) {
    duplicateQuery.$or = [{ email }, { phone }];
  } else if (email) {
    duplicateQuery.email = email;
  } else {
    duplicateQuery.phone = phone;
  }

  const duplicate = await Tenant.findOne(duplicateQuery).select("_id").lean();
  if (duplicate) {
    return NextResponse.json(
      { error: "A tenant with this email or phone already exists on this property" },
      { status: 409 },
    );
  }

  // A member account: the tenant record is created on its own and the member
  // gets an invitation; it is linked only when they accept (decision 2026-12-03).
  if (existingUser?.role === "member") {
    if (existingUser.isActive === false) {
      return NextResponse.json(
        { error: "An inactive account with this email or phone already exists" },
        { status: 409 },
      );
    }
    const tenant = await Tenant.create({
      name: parsed.data.name,
      email: email || undefined,
      phone: phone || undefined,
      propertyId: parsed.data.propertyId,
      ownerId: property.ownerId,
      type: parsed.data.type,
      status,
      joinedAt: status === "active" ? new Date() : undefined,
      notes: parsed.data.notes,
      userId: "",
    });
    await sendTenancyRequest({
      tenantId: String(tenant._id),
      propertyId: parsed.data.propertyId,
      ownerId: property.ownerId,
      memberUserId: String(existingUser._id ?? existingUser.id ?? ""),
      invitedByUserId: scope.userId,
    });
    await writeAuditEvent({
      actor: { userId: scope.userId, role: scope.role },
      action: "tenant.created",
      entityType: "tenant",
      entityId: String(tenant._id),
      scope: { propertyId: parsed.data.propertyId },
      after: { status, propertyId: parsed.data.propertyId, type: parsed.data.type, invited: true },
      request: {
        ip: request.headers.get("x-forwarded-for"),
        userAgent: request.headers.get("user-agent"),
      },
    });
    const created = await Tenant.findById(tenant._id).select(TENANT_SAFE_FIELDS).lean();
    return NextResponse.json({ invitationSent: true, data: created }, { status: 201 });
  }

  // Phone-only path: no email. An existing active tenant is linked directly;
  // otherwise create an active, verified tenant account with a one-time
  // temporary password (no email verification step is needed).
  if (!email) {
    const existingIsUsable =
      !!existingUser && existingUser.isActive !== false && existingUser.isVerified !== false;
    if (existingUser && !existingIsUsable) {
      return NextResponse.json(
        { error: "An inactive account with this phone already exists" },
        { status: 409 },
      );
    }

    let userId = existingUser ? String(existingUser._id ?? existingUser.id ?? "") : "";
    let plainPassword: string | undefined;
    if (!existingUser) {
      const createdAccount = await createPhoneOnlyAccount({
        role: "tenant",
        name: parsed.data.name,
        phone,
      });
      userId = String(createdAccount.user._id);
      plainPassword = createdAccount.password;
    }

    const tenant = await Tenant.create({
      name: parsed.data.name,
      email: undefined,
      phone,
      propertyId: parsed.data.propertyId,
      ownerId: property.ownerId,
      type: parsed.data.type,
      status: "active",
      joinedAt: new Date(),
      notes: parsed.data.notes,
      userId,
    });

    await writeAuditEvent({
      actor: { userId: scope.userId, role: scope.role },
      action: "tenant.created",
      entityType: "tenant",
      entityId: String(tenant._id),
      scope: { propertyId: parsed.data.propertyId },
      after: {
        status: "active",
        propertyId: parsed.data.propertyId,
        type: parsed.data.type,
      },
      request: {
        ip: request.headers.get("x-forwarded-for"),
        userAgent: request.headers.get("user-agent"),
      },
    });

    const created = await Tenant.findById(tenant._id).select(TENANT_SAFE_FIELDS).lean();
    return NextResponse.json(
      {
        created: !!plainPassword,
        ...(plainPassword ? { password: plainPassword } : {}),
        data: { ...created, userId },
      },
      { status: 201 },
    );
  }

  let userId = "";
  let inviteEmailSent: boolean | undefined;
  if (existingUser) {
    const existingIsUsable = existingUser.isActive !== false && existingUser.isVerified !== false;
    if (existingIsUsable) {
      userId = String(existingUser._id ?? existingUser.id ?? "");
    } else {
      // Pending invite: refresh the magic-link token instead of duplicating.
      const verificationToken = crypto.randomUUID();
      const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await User.updateOne(
        { _id: existingUser._id },
        {
          $set: {
            email,
            name: parsed.data.name,
            phone,
            verificationToken: hashLinkToken(verificationToken),
            verificationTokenExpiry,
          },
        },
      );
      inviteEmailSent = await sendInviteEmail(
        email,
        parsed.data.name,
        "tenant",
        verificationToken,
        languageFromCookieHeader(request.headers.get("cookie")),
      );
      if (!inviteEmailSent) {
        console.error("[invite] Invitation email could not be sent", {
          role: "tenant",
          recipient: maskEmail(email),
        });
      }
    }
  }

  const tenant = await Tenant.create({
    name: parsed.data.name,
    email,
    phone: phone || undefined,
    propertyId: parsed.data.propertyId,
    ownerId: property.ownerId,
    type: parsed.data.type,
    status,
    joinedAt: status === "active" ? new Date() : undefined,
    notes: parsed.data.notes,
    userId,
  });

  await writeAuditEvent({
    actor: { userId: scope.userId, role: scope.role },
    action: "tenant.created",
    entityType: "tenant",
    entityId: String(tenant._id),
    scope: { propertyId: parsed.data.propertyId },
    after: {
      status,
      propertyId: parsed.data.propertyId,
      type: parsed.data.type,
    },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  });

  if (!existingUser) {
    // Pre-create an inactive, unverified User so the invite can be a magic-link
    // verify flow (same mechanism as custodian invites). The tenant row keeps
    // userId empty until the invitee verifies and binds on verify-email.
    const randomPassword = crypto.randomBytes(24).toString("base64url").slice(0, 32);
    const passwordHash = await bcrypt.hash(randomPassword, 12);
    const verificationToken = crypto.randomUUID();
    const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await withUserCodeRetry((userCode) =>
      User.create({
        email,
        name: parsed.data.name,
        phone,
        passwordHash,
        role: "tenant",
        isActive: false,
        isVerified: false,
        verificationToken: hashLinkToken(verificationToken),
        verificationTokenExpiry,
        userCode,
      }),
    );

    inviteEmailSent = await sendInviteEmail(
      email,
      parsed.data.name,
      "tenant",
      verificationToken,
      languageFromCookieHeader(request.headers.get("cookie")),
    );
    if (!inviteEmailSent) {
      console.error("[invite] Invitation email could not be sent", {
        role: "tenant",
        recipient: maskEmail(email),
      });
    }
  }

  const created = await Tenant.findById(tenant._id).select(TENANT_SAFE_FIELDS).lean();

  return NextResponse.json(
    {
      data: created,
      ...(inviteEmailSent === undefined ? {} : { emailSent: inviteEmailSent }),
      ...(inviteEmailSent === false ? { warning: INVITE_EMAIL_WARNING } : {}),
    },
    { status: 201 },
  );
}
