import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit-records";
import { AUTO_REVIEWER, runListingCheck } from "@/lib/listing-check";
import { duplicatePhotoCount, listerView, saleCheckInput } from "@/lib/listing-check/subjects";
import { guardWrite, loadSaleForOwner, requireOwner, saleActor } from "@/lib/sale-access";
import { notifySaleReviewed, notifySaleSubmitted } from "@/lib/sale-notify";
import {
  type SaleListingDoc,
  saleExpiryFromNow,
  saleSubmissionProblems,
  toOwnerSaleListing,
} from "@/lib/sales";
import { VERIFICATION_REQUIRED_CODE, VERIFICATION_REQUIRED_MESSAGE } from "@/lib/verification";
import { ownerCanPublish } from "@/lib/verification-server";
import { Property } from "@/models/Property";
import { SaleListing } from "@/models/SaleListing";

/**
 * Sends a draft (or a rejected listing after fixes) through the automatic
 * check (client decision 2026-12-03): nothing found → on the Marketplace at
 * once for 60 days; anything found → under review by Custodian Homes.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite(request, 10);
  if (guard) return guard;
  const actor = await saleActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = requireOwner(actor);
  if (denied) return denied;
  const { id } = await context.params;
  const doc = await loadSaleForOwner(actor, id);
  if (doc instanceof NextResponse) return doc;
  if (doc.status !== "draft" && doc.status !== "rejected") {
    return NextResponse.json({ error: "Only a draft can be sent for review" }, { status: 409 });
  }
  if (!(await ownerCanPublish(actor.userId))) {
    return NextResponse.json(
      { error: VERIFICATION_REQUIRED_MESSAGE, code: VERIFICATION_REQUIRED_CODE },
      { status: 403 },
    );
  }
  const problems = saleSubmissionProblems(doc);
  if (problems.length > 0) {
    return NextResponse.json({ error: problems[0], problems }, { status: 400 });
  }

  // Claim it first: from here it counts as an open listing, so a submission of the
  // same home at the same moment sees this one (and a double click gets 409). Until
  // the check finishes it reads "could not finish": if the run dies, a person looks.
  const claimedAt = new Date();
  const claim = await SaleListing.updateOne(
    { _id: id, status: { $in: ["draft", "rejected"] } },
    {
      $set: {
        status: "submitted",
        submittedAt: claimedAt,
        reviewNote: "",
        checkReasons: [{ code: "check_failed" }],
        checkedAt: null,
      },
    },
  );
  if (claim.modifiedCount === 0) {
    return NextResponse.json({ error: "Only a draft can be sent for review" }, { status: 409 });
  }

  const property = (await Property.findById(doc.propertyId).select("title location").lean()) as {
    title?: string;
    location?: string;
  } | null;
  const check = await runListingCheck(saleCheckInput(doc, property));
  const now = new Date();
  const set = check.passed
    ? {
        status: "approved",
        approvedAt: now,
        expiresAt: saleExpiryFromNow(now),
        reviewedByUserId: AUTO_REVIEWER,
        reviewedAt: now,
        reviewNote: "",
        checkReasons: [],
        checkedAt: now,
        duplicateFlags: 0,
      }
    : {
        checkReasons: check.reasons,
        checkedAt: now,
        duplicateFlags: duplicatePhotoCount(check.reasons),
      };
  // Only if nobody edited or withdrew it while it was being checked.
  const res = await SaleListing.updateOne(
    { _id: id, status: "submitted", submittedAt: claimedAt },
    { $set: set },
  );
  if (res.modifiedCount === 0) {
    return NextResponse.json(
      { error: "The listing changed while it was being checked. Publish it again." },
      { status: 409 },
    );
  }
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    action: check.passed ? "sale_listing.auto_approved" : "sale_listing.flagged",
    entityType: "sale_listing",
    entityId: id,
    scope: { propertyId: doc.propertyId, unitId: doc.unitId },
    after: { reasons: check.reasons.map((r) => r.code) },
  });
  const fresh = (await SaleListing.findById(id).lean()) as SaleListingDoc;
  if (check.passed) await notifySaleReviewed(fresh);
  else await notifySaleSubmitted(fresh);
  return NextResponse.json({
    data: toOwnerSaleListing(fresh),
    check: { passed: check.passed, ...listerView(check.reasons) },
  });
}
