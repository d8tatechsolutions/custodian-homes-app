import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { writeAuditEvent } from "@/lib/audit";
import {
  guardWrite,
  listingActor,
  loadOwnListing,
  requireVerifiedBroker,
} from "@/lib/broker-listing-access";
import {
  type BrokerListingDoc,
  expiryFromNow,
  submissionProblems,
  toPrivateBrokerListing,
} from "@/lib/broker-listings";
import { notifyBrokerListingReviewed, notifyBrokerListingSubmitted } from "@/lib/broker-notify";
import { AUTO_REVIEWER, runListingCheck } from "@/lib/listing-check";
import { brokerCheckInput, duplicatePhotoCount, listerView } from "@/lib/listing-check/subjects";
import { BrokerListing } from "@/models/BrokerListing";

/**
 * Sends a draft (or a rejected listing after fixes) through the automatic
 * check (client decision 2026-12-03) once the required evidence is in:
 * nothing found → live at once for 60 days (the system admin can still take
 * it down); anything found → under review by Custodian Homes.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite(request, 10);
  if (guard) return guard;
  const actor = await listingActor(request);
  if (actor instanceof NextResponse) return actor;
  const denied = await requireVerifiedBroker(actor);
  if (denied) return denied;
  const { id } = await context.params;
  const doc = await loadOwnListing(actor, id);
  if (doc instanceof NextResponse) return doc;
  if (doc.status !== "draft" && doc.status !== "rejected") {
    return NextResponse.json({ error: "Only a draft can be submitted" }, { status: 409 });
  }
  const problems = submissionProblems(doc);
  if (problems.length > 0) {
    return NextResponse.json({ error: problems[0], problems }, { status: 400 });
  }

  // Claim it first: from here it counts as an open listing, so a submission of the
  // same home at the same moment sees this one (and a double click gets 409). Until
  // the check finishes it reads "could not finish": if the run dies, a person looks.
  const claimedAt = new Date();
  const claim = await BrokerListing.updateOne(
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
    return NextResponse.json({ error: "Only a draft can be submitted" }, { status: 409 });
  }

  const check = await runListingCheck(brokerCheckInput(doc));
  const now = new Date();
  const set = check.passed
    ? {
        status: "approved",
        approvedAt: now,
        expiresAt: expiryFromNow(now),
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
  const res = await BrokerListing.updateOne(
    { _id: id, status: "submitted", submittedAt: claimedAt },
    { $set: set },
  );
  if (res.modifiedCount === 0) {
    return NextResponse.json(
      { error: "The listing changed while it was being checked. Publish it again." },
      { status: 409 },
    );
  }
  await writeAuditEvent({
    actor: { userId: actor.userId, role: "broker" },
    action: check.passed ? "broker_listing.auto_approved" : "broker_listing.flagged",
    entityType: "broker_listing",
    entityId: id,
    after: { reasons: check.reasons.map((r) => r.code) },
  });
  const fresh = (await BrokerListing.findById(id).lean()) as BrokerListingDoc;
  if (check.passed) await notifyBrokerListingReviewed(fresh);
  else await notifyBrokerListingSubmitted(fresh);
  return NextResponse.json({
    data: toPrivateBrokerListing(fresh),
    check: { passed: check.passed, ...listerView(check.reasons) },
  });
}
