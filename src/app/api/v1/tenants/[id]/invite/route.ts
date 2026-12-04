import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { isValidObjectId } from "mongoose";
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
import { getTenantScope, requirePermission, tenantMatchesScope } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { sendTenancyRequest } from "@/lib/tenancy-requests";
import { linkTenantRecords } from "@/lib/tenant-account";
import { withUserCodeRetry } from "@/lib/user-code";
import { createPhoneOnlyAccount, resolveUserByContact } from "@/lib/user-identity";
import { TENANT_SAFE_FIELDS, Tenant } from "@/models/Tenant";
import { User } from "@/models/User";

const inviteInput = z
  .object({
    email: z.string().trim().toLowerCase().email().optional(),
    phone: z.string().trim().max(32).optional(),
  })
  .refine((data) => data.email || data.phone, "Email or phone is required");

const INVITE_EMAIL_WARNING =
  "Account created, but the invitation email could not be sent. Contact support.";

/**
 * Invite a tenant without an account to the platform (decision 2026-12-02).
 * Uses the same steps as adding a tenant with an email or phone: an email gets
 * an invitation link (the record is linked when they confirm it), a phone gets
 * an account with a temporary password at once, and an existing tenant account
 * with that contact is linked straight away.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;

  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid tenant id" }, { status: 400 });
  }

  const authError = await requirePermission(request, "tenant:manage");
  if (authError) return authError;

  const scope = await getTenantScope(request);
  if (scope instanceof NextResponse) return scope;

  await connectToDatabase();
  const tenant = (await Tenant.findById(id).lean()) as {
    _id: unknown;
    name: string;
    propertyId: string;
    ownerId: string;
    userId?: string;
    noAccount?: boolean;
  } | null;
  if (!tenant || !tenantMatchesScope(tenant, scope)) {
    return NextResponse.json({ error: "Tenant not found" }, { status: 404 });
  }
  if (!tenant.noAccount || tenant.userId) {
    return NextResponse.json({ error: "This tenant already has an account" }, { status: 409 });
  }

  const parsed = inviteInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter an email or a phone number", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const identity = await resolveUserByContact(parsed.data);
  if (!identity.ok) {
    return NextResponse.json(
      { error: identity.message },
      { status: identity.kind === "identity-conflict" ? 409 : 400 },
    );
  }
  const { email, phone, user: existingUser } = identity;
  if (existingUser?.role && existingUser.role !== "tenant" && existingUser.role !== "member") {
    return NextResponse.json(
      { error: "This contact already belongs to another kind of account" },
      { status: 409 },
    );
  }

  const contact: Array<Record<string, string>> = [];
  if (email) contact.push({ email });
  if (phone) contact.push({ phone });
  const duplicate = await Tenant.findOne({
    _id: { $ne: tenant._id },
    propertyId: tenant.propertyId,
    $or: contact,
  })
    .select("_id")
    .lean();
  if (duplicate) {
    return NextResponse.json(
      { error: "A tenant with this email or phone already exists on this property" },
      { status: 409 },
    );
  }

  await Tenant.updateOne(
    { _id: tenant._id },
    {
      $set: {
        ...(email ? { email } : {}),
        ...(phone ? { phone } : {}),
        invitedAt: new Date(),
      },
    },
  );

  const existingId = existingUser ? String(existingUser._id ?? existingUser.id ?? "") : "";
  const usable =
    !!existingUser && existingUser.isActive !== false && existingUser.isVerified !== false;
  let linked = false;
  let password: string | undefined;
  let emailSent: boolean | undefined;

  let invitationSent = false;
  if (existingUser?.role === "member" && existingId && existingUser.isActive !== false) {
    // A member account: they get an invitation and are linked when they
    // accept (decision 2026-12-03).
    await sendTenancyRequest({
      tenantId: String(tenant._id),
      propertyId: tenant.propertyId,
      ownerId: tenant.ownerId,
      memberUserId: existingId,
      invitedByUserId: scope.userId,
    });
    invitationSent = true;
  } else if (existingUser?.role === "member") {
    return NextResponse.json(
      { error: "An inactive account with this email or phone already exists" },
      { status: 409 },
    );
  } else if (usable && existingId) {
    // They already have a tenant account: link it now.
    await linkTenantRecords({ _id: tenant._id }, existingId);
    linked = true;
  } else if (!email) {
    if (existingUser) {
      return NextResponse.json(
        { error: "An inactive account with this phone already exists" },
        { status: 409 },
      );
    }
    const created = await createPhoneOnlyAccount({ role: "tenant", name: tenant.name, phone });
    await linkTenantRecords({ _id: tenant._id }, String(created.user._id));
    password = created.password;
    linked = true;
  } else {
    // An invitation link; the record is linked when they confirm their email.
    const verificationToken = crypto.randomUUID();
    const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
    if (existingUser) {
      await User.updateOne(
        { _id: existingUser._id },
        {
          $set: {
            email,
            name: tenant.name,
            ...(phone ? { phone } : {}),
            verificationToken: hashLinkToken(verificationToken),
            verificationTokenExpiry,
          },
        },
      );
    } else {
      const randomPassword = crypto.randomBytes(24).toString("base64url").slice(0, 32);
      await withUserCodeRetry(async (userCode) =>
        User.create({
          email,
          name: tenant.name,
          phone: phone || undefined,
          passwordHash: await bcrypt.hash(randomPassword, 12),
          role: "tenant",
          isActive: false,
          isVerified: false,
          verificationToken: hashLinkToken(verificationToken),
          verificationTokenExpiry,
          userCode,
        }),
      );
    }
    emailSent = await sendInviteEmail(
      email,
      tenant.name,
      "tenant",
      verificationToken,
      languageFromCookieHeader(request.headers.get("cookie")),
    );
    if (!emailSent) {
      console.error("[invite] Invitation email could not be sent", {
        role: "tenant",
        recipient: maskEmail(email),
      });
    }
  }

  await writeAuditEvent({
    actor: { userId: scope.userId, role: scope.role },
    action: "tenant.invited",
    entityType: "tenant",
    entityId: String(tenant._id),
    scope: { propertyId: tenant.propertyId },
    after: { linked, invitationSent, by: email ? "email" : "phone" },
    request: {
      ip: request.headers.get("x-forwarded-for"),
      userAgent: request.headers.get("user-agent"),
    },
  });

  const data = await Tenant.findById(tenant._id).select(TENANT_SAFE_FIELDS).lean();
  return NextResponse.json({
    data,
    linked,
    ...(invitationSent ? { invitationSent } : {}),
    ...(password ? { password } : {}),
    ...(emailSent === undefined ? {} : { emailSent }),
    ...(emailSent === false ? { warning: INVITE_EMAIL_WARNING } : {}),
  });
}
