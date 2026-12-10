import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireCan } from "@/lib/crm/actor";
import { addSnag, keysFromCrm, markSnagFixed, staffSignOffSnag } from "@/lib/crm/aftercare";
import { crmErrorResponse, crmRequestActor, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { requestApproval } from "@/lib/crm/approvals";
import { bookingDetail } from "@/lib/crm/bookings";
import {
  CONVEYANCING_STAGES,
  claimCodeFor,
  DOCUMENT_KINDS,
  reviewSaleDocument,
  sendDemandNote,
  setConveyancing,
  uploadSaleDocument,
} from "@/lib/crm/documents";
import {
  addDebitNote,
  recordPayment,
  requestCreditNote,
  requestRefund,
  updateFinance,
} from "@/lib/crm/money";
import {
  cancelBooking,
  cancellationOutcome,
  loadBooking,
  loadProject,
  reviseBookingSchedule,
  setSplits,
  settingsOf,
  signAgreement,
  swapUnit,
} from "@/lib/crm/stock";
import { IdentityError, startClientCheck } from "@/lib/identity";
import { isUploadedFileUrl } from "@/lib/upload-rules";
import { PAYMENT_METHODS } from "@/models/Development";

const objectId = z.string().refine(isValidObjectId, "Invalid id");
const amount = z.coerce.number().positive("Enter the amount").max(100_000_000_000);
const reason = z.string().trim().min(3, "Say why").max(500);
const uploadedFile = z.string().max(500).refine(isUploadedFileUrl, "Upload the file again");
const photos = z.array(uploadedFile).max(8).optional();
const scheduleRows = z
  .array(
    z.object({
      dueDate: z.coerce.date(),
      amount,
      label: z.string().trim().max(100).optional(),
    }),
  )
  .min(1)
  .max(120);

const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sign"), signedOn: z.coerce.date() }),
  z.object({ action: z.literal("cancel"), reason, refundDue: z.coerce.number().min(0).optional() }),
  z.object({ action: z.literal("swap"), toUnitId: objectId, reason: reason.optional() }),
  z.object({ action: z.literal("revise"), rows: scheduleRows, reason }),
  z.object({
    action: z.literal("splits"),
    splits: z
      .array(
        z.object({
          userId: objectId,
          kind: z.enum(["staff", "broker"]),
          share: z.number().min(0).max(100),
        }),
      )
      .max(6),
  }),
  z.object({
    action: z.literal("pay"),
    amount,
    paidOn: z.coerce.date(),
    method: z.enum(PAYMENT_METHODS),
    reference: z.string().trim().max(100).optional(),
    accountId: objectId.optional(),
    lender: z.string().trim().max(150).optional(),
    etimsNumber: z.string().trim().max(60).optional(),
  }),
  z.object({ action: z.literal("debit_note"), amount, reason, dueDate: z.coerce.date() }),
  z.object({ action: z.literal("credit_note"), amount, reason }),
  z.object({
    action: z.literal("refund"),
    amount,
    paidOn: z.coerce.date(),
    method: z.enum(PAYMENT_METHODS),
    reference: z.string().trim().max(100).optional(),
  }),
  z.object({
    action: z.literal("finance"),
    lender: z.string().trim().max(150).optional(),
    lenderType: z.enum(["", "bank", "sacco", "other"]).optional(),
    amount: z.coerce.number().min(0).max(100_000_000_000).optional(),
    stage: z
      .enum(["application", "offer_letter", "undertaking", "disbursing", "disbursed"])
      .optional(),
    note: z.string().trim().max(500).optional(),
    fileUrl: uploadedFile.optional(),
  }),
  z.object({
    action: z.literal("conveyancing"),
    stage: z.enum(CONVEYANCING_STAGES),
    note: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal("document"),
    kind: z.enum(DOCUMENT_KINDS),
    fileUrl: uploadedFile,
    fileName: z.string().trim().max(200),
  }),
  z.object({
    action: z.literal("document_review"),
    fileUrl: uploadedFile,
    decision: z.enum(["check", "remove"]),
  }),
  z.object({ action: z.literal("demand_note"), payByDays: z.coerce.number().int().min(1).max(60) }),
  z.object({
    action: z.literal("snag"),
    title: z.string().trim().min(2, "Describe the snag").max(200),
    details: z.string().trim().max(2000).optional(),
    room: z.string().trim().max(80).optional(),
    photos,
  }),
  z.object({
    action: z.literal("snag_fixed"),
    snagId: objectId,
    note: z.string().trim().max(500).optional(),
  }),
  z.object({ action: z.literal("snag_sign_off"), snagId: objectId, note: reason }),
  z.object({ action: z.literal("keys"), overrideReason: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal("identity_check") }),
  z.object({ action: z.literal("claim_code") }),
]);

/** One booking with its money, papers, approvals and aftercare. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    return NextResponse.json({ data: await bookingDetail(actor, id) });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the booking");
  }
}

/**
 * Everything done on a booking. Cancellations, swaps, revised schedules,
 * credit notes and refunds are the developer's; staff ask and the developer
 * approves (Approvals).
 */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 40);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  const { actor } = write;
  const body = parsed.data;
  if (actor.kind === "broker") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const dev = actor.kind === "developer";
  let data: Record<string, unknown> = { ok: true };
  try {
    const booking = await loadBooking(actor, id);
    const ask = async (
      kind: Parameters<typeof requestApproval>[1]["kind"],
      payload: Record<string, unknown>,
      why: string,
    ) => {
      requireCan(actor, "bookings_make");
      const { id: approvalId } = await requestApproval(actor, {
        kind,
        developmentId: booking.developmentId,
        reservationId: id,
        clientId: booking.clientId ?? "",
        payload,
        reason: why,
      });
      data = { approvalId, requested: true };
    };
    switch (body.action) {
      case "sign":
        await signAgreement(actor, { id, signedOn: body.signedOn });
        break;
      case "cancel": {
        if (dev) {
          data = await cancelBooking(actor.developerId, {
            id,
            reason: body.reason,
            byUserId: actor.userId,
            refundDue: body.refundDue,
          });
        } else {
          const project = await loadProject(actor, booking.developmentId);
          const outcome = cancellationOutcome(settingsOf(project).cancellation, booking);
          await ask(
            "cancellation",
            { refundDue: outcome.refundDue, outcome: outcome.outcome },
            body.reason,
          );
        }
        break;
      }
      case "swap":
        if (dev)
          await swapUnit(actor.developerId, {
            id,
            toUnitId: body.toUnitId,
            byUserId: actor.userId,
          });
        else await ask("unit_swap", { toUnitId: body.toUnitId }, body.reason ?? "");
        break;
      case "revise": {
        const rows = body.rows.map((r) => ({ ...r, dueDate: r.dueDate }));
        if (dev)
          await reviseBookingSchedule(actor.developerId, {
            id,
            rows,
            byUserId: actor.userId,
            reason: body.reason,
          });
        else
          await ask(
            "schedule_revision",
            { rows: rows.map((r) => ({ ...r, dueDate: r.dueDate.toISOString() })) },
            body.reason,
          );
        break;
      }
      case "splits":
        await setSplits(actor, { id, splits: body.splits });
        break;
      case "pay":
        data = await recordPayment(actor, { reservationId: id, ...body });
        break;
      case "debit_note":
        data = await addDebitNote(actor, { reservationId: id, ...body });
        break;
      case "credit_note":
        data = await requestCreditNote(actor, {
          reservationId: id,
          amount: body.amount,
          reason: body.reason,
        });
        break;
      case "refund":
        data = await requestRefund(actor, { reservationId: id, ...body });
        break;
      case "finance":
        await updateFinance(actor, { reservationId: id, ...body, fileKey: body.fileUrl });
        break;
      case "conveyancing":
        await setConveyancing(actor, { reservationId: id, stage: body.stage, note: body.note });
        break;
      case "document":
        await uploadSaleDocument(actor, { reservationId: id, ...body });
        break;
      case "document_review":
        await reviewSaleDocument(actor, {
          reservationId: id,
          fileUrl: body.fileUrl,
          action: body.decision,
        });
        break;
      case "demand_note":
        data = await sendDemandNote(actor, { reservationId: id, payByDays: body.payByDays });
        break;
      case "snag":
        data = await addSnag(actor, { reservationId: id, ...body });
        break;
      case "snag_fixed":
        await markSnagFixed(actor, body.snagId, body.note);
        break;
      case "snag_sign_off":
        await staffSignOffSnag(actor, body.snagId, body.note);
        break;
      case "keys":
        data = await keysFromCrm(actor, { reservationId: id, overrideReason: body.overrideReason });
        break;
      case "identity_check": {
        requireCan(actor, "documents_manage");
        if (!booking.clientId)
          return NextResponse.json({ error: "Client not found" }, { status: 404 });
        data = await startClientCheck({
          developerId: actor.developerId,
          clientId: booking.clientId,
          requestedByUserId: actor.userId,
        });
        break;
      }
      case "claim_code": {
        if (!booking.clientId)
          return NextResponse.json({ error: "Client not found" }, { status: 404 });
        data = { code: await claimCodeFor(actor, booking.clientId) };
        break;
      }
    }
    return NextResponse.json({ data });
  } catch (error) {
    if (error instanceof IdentityError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return crmErrorResponse(error, "Could not update the booking");
  }
}
