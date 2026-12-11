import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { asSoftDeleteModel } from "@/lib/mongoose-soft-delete";
import { MoveInError, startMoveIn } from "@/lib/move-in";
import { notifyUser } from "@/lib/notifications";
import { requirePermission } from "@/lib/permissions";
import { isHomeSeeker } from "@/lib/roles";
import { applicationDecisionInput } from "@/lib/schemas/application";
import { Application } from "@/models/Application";
import { Tenant } from "@/models/Tenant";
import { User } from "@/models/User";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;

  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectToDatabase();
  const application = await Application.findById(id);
  if (!application) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const authError = await requirePermission(request, "application:manage", {
    resource: {
      ownerId: application.ownerId,
      propertyId: application.propertyId,
      unitId: application.unitId ? String(application.unitId) : undefined,
    },
  });
  if (authError) return authError;

  const body = await readJsonBody(request);
  const parsed = applicationDecisionInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid decision payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const previousStatus = application.status;
  const isFirstApproval = parsed.data.status === "approved" && previousStatus !== "approved";

  if (isFirstApproval) {
    // Approving admits the applicant as a tenant record. With a unit, the unit
    // is held for them and a move-in invoice (deposit and first month) is
    // issued; they move in when it is paid (decisions TEN-1, DEP-1). Both run
    // before the decision is written: a failure leaves the application pending.
    if (application.unitId) {
      // Claim the move-in first so a double click never issues two invoices.
      const claim = await Application.updateOne(
        {
          _id: application._id,
          status: { $ne: "approved" },
          "moveIn.status": { $in: ["none", null] },
        },
        { $set: { "moveIn.status": "awaiting_payment" } },
      );
      if ((claim?.modifiedCount ?? 0) === 0) {
        return NextResponse.json(
          { error: "This application is already being approved" },
          { status: 409 },
        );
      }
      const tenantId = await admitApprovedApplicant(application);
      try {
        const moveIn = await startMoveIn({
          application: {
            _id: application._id,
            unitId: String(application.unitId),
            propertyId: application.propertyId,
            ownerId: application.ownerId,
            applicantUserId: application.applicantUserId,
          },
          tenantId,
        });
        // Kept on the document that is saved below, so the answer shows it too.
        application.moveIn = {
          status: "awaiting_payment",
          invoiceId: moveIn.invoiceId,
          reservedUntil: moveIn.reservedUntil,
          movedInAt: null,
        };
      } catch (error) {
        await Application.updateOne(
          { _id: application._id },
          { $set: { "moveIn.status": "none" } },
        );
        if (error instanceof MoveInError) {
          return NextResponse.json({ error: error.message }, { status: error.status });
        }
        throw error;
      }
    } else {
      await admitApprovedApplicant(application);
    }
  }

  // Persist the decision last.
  application.status = parsed.data.status;
  application.decisionNote = parsed.data.decisionNote ?? "";
  application.decidedById = auth.userId;
  application.decidedAt = new Date();
  await application.save();

  await tellApplicant(application, parsed.data.status, parsed.data.decisionNote ?? "");
  // One home, one tenant: the other open applications for this unit are
  // declined and told so (decision TEN-4).
  if (isFirstApproval && application.unitId) {
    await declineOthersForUnit(application);
  }

  return NextResponse.json({ data: application.toObject() });
}

/**
 * Create or bind the Tenant record for an approved application. Idempotent:
 * finds an existing tenancy by `{propertyId,email}` and heals its `userId`
 * binding instead of creating a duplicate. Returns the tenant's `_id` so the
 * caller can immediately allocate a unit to it.
 */
async function admitApprovedApplicant(application: {
  propertyId: string;
  ownerId: string;
  applicantUserId: string;
  applicantName: string;
  applicantEmail: string;
}): Promise<string> {
  const email = application.applicantEmail.trim().toLowerCase();
  const existing = await Tenant.findOne({
    propertyId: application.propertyId,
    email,
  }).lean();

  if (existing) {
    await Tenant.updateOne(
      { _id: existing._id },
      {
        $set: {
          userId: application.applicantUserId,
          status: "active",
          ownerId: application.ownerId,
        },
      },
    );
    return String(existing._id);
  }

  const created = await Tenant.create({
    name: application.applicantName,
    email,
    propertyId: application.propertyId,
    ownerId: application.ownerId,
    status: "active",
    userId: application.applicantUserId,
    joinedAt: new Date(),
  });
  return String(created._id);
}

export async function DELETE(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;

  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectToDatabase();
  const user = await User.findById(auth.userId).select("role isActive").lean();
  if (!user?.isActive) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await Application.findById(id).select("applicantUserId status").lean();
  if (!application) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (!isHomeSeeker(user.role) || application.applicantUserId !== auth.userId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (application.status !== "pending") {
    return NextResponse.json(
      { error: "Only a pending application can be withdrawn" },
      { status: 400 },
    );
  }

  await asSoftDeleteModel(Application).softDeleteById(id);
  return NextResponse.json({ data: { _id: id } });
}

/** Tells the applicant what was decided (approvals with a unit get the move-in notice instead). */
async function tellApplicant(
  application: { _id: unknown; applicantUserId: string; propertyId: string; unitId?: string },
  status: string,
  note: string,
) {
  if (status === "approved" && application.unitId) return;
  const approved = status === "approved";
  await notifyUser(application.applicantUserId, {
    type: "application:decided",
    title: approved ? "Application approved" : "Application not accepted",
    body: approved
      ? "Your application was approved. The property team will contact you about moving in."
      : `Your application was not accepted.${note ? ` ${note}` : ""}`,
    localize: (t) => ({
      title: t(approved ? "Application approved" : "Application not accepted"),
      body: approved
        ? t("Your application was approved. The property team will contact you about moving in.")
        : `${t("Your application was not accepted.")}${note ? ` ${note}` : ""}`,
    }),
    data: { eventId: `${String(application._id)}:${status}` },
    link: `/properties/${application.propertyId}`,
    channels: ["in-app", "email"],
  }).catch((error) => console.error("[applications] decision notice failed", error));
}

async function declineOthersForUnit(application: {
  _id: unknown;
  unitId?: string;
  propertyId: string;
}) {
  const others = (await Application.find({
    _id: { $ne: application._id },
    unitId: application.unitId,
    status: "pending",
    deletedAt: null,
  })
    .select("_id applicantUserId propertyId")
    .lean()) as { _id: unknown; applicantUserId: string; propertyId: string }[];
  const note = "Another applicant was accepted for this home.";
  for (const other of others) {
    const result = await Application.updateOne(
      { _id: other._id, status: "pending" },
      {
        $set: {
          status: "rejected",
          decisionNote: note,
          decidedAt: new Date(),
          decidedById: "system",
        },
      },
    );
    if ((result?.modifiedCount ?? 0) === 0) continue;
    await notifyUser(other.applicantUserId, {
      type: "application:decided",
      title: "Home no longer available",
      body: "Another applicant was accepted for this home. Other homes in the same building may still be free.",
      localize: (t) => ({
        title: t("Home no longer available"),
        body: t(
          "Another applicant was accepted for this home. Other homes in the same building may still be free.",
        ),
      }),
      data: { eventId: `${String(other._id)}:rejected` },
      // Same building first: its page lists the units still free.
      link: `/properties/${other.propertyId}`,
      channels: ["in-app", "email"],
    }).catch((error) => console.error("[applications] decline notice failed", error));
  }
}
