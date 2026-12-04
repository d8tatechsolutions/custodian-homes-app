import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { formatKES } from "@/lib/format";
import { recordTaskActivity } from "@/lib/maintenance/activity";
import { resolveCostApprover } from "@/lib/maintenance/approver";
import { actualCost, emptyCost, overrunNeedsApproval } from "@/lib/maintenance/costs";
import { TASK_PAYER_LABELS } from "@/lib/maintenance/enums";
import { type NoticeTask, notifyCostAwaitingApproval } from "@/lib/maintenance/notify";
import { guardMutation, loadScopedTask, respondWithTask } from "@/lib/maintenance/route-helpers";
import { costInput } from "@/lib/schemas/maintenance";
import { Property } from "@/models/Property";
import { Task } from "@/models/Task";

/**
 * Records actual costs (labour, materials), who pays, and whether the vendor
 * has been paid. Anyone managing the task may enter actual costs; deciding who
 * pays and recording vendor payments is for supervisors (admin, custodian).
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const guard = await guardMutation(request);
  if (guard) return guard;
  const { id } = await context.params;

  const loaded = await loadScopedTask(request, id, "task:manage");
  if (loaded instanceof NextResponse) return loaded;
  const { task, actor, actorName } = loaded;

  const parsed = costInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid cost details", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const supervisor =
    actor.role === "admin" || actor.role === "custodian" || actor.role === "system-admin";
  const { labourAmount, materialsAmount, payer, vendorPayment } = parsed.data;

  if ((payer !== undefined || vendorPayment !== undefined) && !supervisor) {
    return NextResponse.json(
      { error: "Only the owner or custodian can set who pays or record service provider payments" },
      { status: 403 },
    );
  }
  if (task.status === "cancelled") {
    return NextResponse.json({ error: "Reopen the task before recording costs" }, { status: 409 });
  }
  if (payer !== undefined && task.cost?.tenantInvoiceId && payer !== "tenant") {
    return NextResponse.json(
      { error: "The tenant has already been billed; void that invoice before changing who pays" },
      { status: 409 },
    );
  }

  const base = task.cost ? {} : { cost: emptyCost() };
  const set: Record<string, unknown> = {};
  const changes: string[] = [];
  if (labourAmount !== undefined) {
    set["cost.labourAmount"] = labourAmount;
    changes.push(`labour ${formatKES(labourAmount)}`);
  }
  if (materialsAmount !== undefined) {
    set["cost.materialsAmount"] = materialsAmount;
    changes.push(`materials ${formatKES(materialsAmount)}`);
  }
  if (payer !== undefined) {
    set["cost.payer"] = payer;
    changes.push(`paid by ${TASK_PAYER_LABELS[payer]}`);
  }
  // TSK-1: a final cost more than 10% over the quote needs a receipt and the
  // approver's OK. The owner or manager entering it is that OK.
  let overrunNotice: { approverUserId: string; amount: number } | null = null;
  if (labourAmount !== undefined || materialsAmount !== undefined) {
    const actual = actualCost({
      labourAmount: labourAmount ?? task.cost?.labourAmount ?? 0,
      materialsAmount: materialsAmount ?? task.cost?.materialsAmount ?? 0,
    });
    const quote = task.cost?.quote?.amount ?? 0;
    if (overrunNeedsApproval(quote, actual)) {
      if ((task.receipts?.length ?? 0) === 0) {
        return NextResponse.json(
          { error: "The cost is more than 10% over the quote. Add the receipt first." },
          { status: 400 },
        );
      }
      const ownerSide = actor.role === "admin" || actor.role === "system-admin";
      if (ownerSide) {
        set["cost.overrun"] = {
          status: "approved",
          amount: actual,
          quoteAmount: quote,
          approverUserId: actor.userId,
          decidedBy: actor.userId,
          decidedAt: new Date(),
          note: "",
        };
      } else {
        const property = (await Property.findById(task.propertyId).select("ownerId").lean()) as {
          ownerId?: string;
        } | null;
        const approver = await resolveCostApprover(
          task.propertyId,
          String(property?.ownerId ?? task.ownerId),
        );
        if (!approver) {
          return NextResponse.json(
            { error: "This property has no one who can approve costs" },
            { status: 409 },
          );
        }
        set["cost.overrun"] = {
          status: "pending",
          amount: actual,
          quoteAmount: quote,
          approverUserId: approver.userId,
          decidedBy: "",
          decidedAt: null,
          note: "",
        };
        overrunNotice = { approverUserId: approver.userId, amount: actual };
      }
      changes.push(`over the quote of ${formatKES(quote)}`);
    } else {
      set["cost.overrun"] = null;
    }
  }
  if (vendorPayment !== undefined) {
    if (vendorPayment.status === "paid") {
      // TSK-4: the provider's payment needs a reference or a receipt.
      if (!vendorPayment.reference && (task.receipts?.length ?? 0) === 0) {
        return NextResponse.json(
          { error: "Add the payment reference or the provider's receipt" },
          { status: 400 },
        );
      }
      const overrun = set["cost.overrun"] !== undefined ? set["cost.overrun"] : task.cost?.overrun;
      const overrunStatus = (overrun as { status?: string } | null | undefined)?.status;
      if (overrunStatus === "pending" || overrunStatus === "rejected") {
        return NextResponse.json(
          { error: "The cost over the quote has not been approved yet" },
          { status: 409 },
        );
      }
      set["cost.vendorPayment"] = {
        status: "paid",
        paidAt: vendorPayment.paidAt ? new Date(`${vendorPayment.paidAt}T00:00:00Z`) : new Date(),
        method: vendorPayment.method,
        reference: vendorPayment.reference,
      };
      changes.push("vendor marked paid");
    } else {
      set["cost.vendorPayment"] = { status: "unpaid", paidAt: null, method: "", reference: "" };
      changes.push("vendor marked unpaid");
    }
  }
  if (changes.length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  // Seed a complete cost block first when the task has none, then apply paths.
  if (base.cost) await Task.updateOne({ _id: task._id, cost: { $exists: false } }, { $set: base });
  await Task.updateOne({ _id: task._id }, { $set: set });

  if (overrunNotice) {
    await notifyCostAwaitingApproval(
      task as NoticeTask,
      overrunNotice.approverUserId,
      overrunNotice.amount,
    );
  }

  const kind = vendorPayment !== undefined ? "vendor_payment" : "cost";
  await recordTaskActivity(
    task,
    { userId: actor.userId, role: actor.role, name: actorName },
    kind,
    `Updated costs: ${changes.join(", ")}`,
    parsed.data,
  );
  return respondWithTask(task._id);
}
