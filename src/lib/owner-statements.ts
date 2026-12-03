import { connectToDatabase } from "@/lib/mongoose";
import { Invoice } from "@/models/Invoice";
import type { RentPayee } from "@/models/ManagerAppointment";
import { Remittance } from "@/models/Remittance";
import { Task } from "@/models/Task";

/**
 * The monthly owner statement for a managed property (client decision
 * 2026-12-03). For one billing month:
 * - billed and collected: the property's issued invoices for that month;
 * - management fee: the agreed percentage of the RENT part collected (never the
 *   service charge, as with broker commission);
 * - repairs: finished tasks the owner pays for, completed that month;
 * - rent to the owner's account: the owner owes the manager the fee;
 * - rent to the manager's account: the manager owes the owner what was
 *   collected less the fee and repairs, less what they already sent on.
 * Records only: nothing is paid through the platform.
 */

export interface OwnerStatement {
  period: string;
  rentTo: RentPayee;
  feePercent: number;
  invoices: number;
  billed: number;
  collected: number;
  rentCollected: number;
  fee: number;
  repairs: number;
  remitted: number;
  /** rentTo "owner": the fee the owner owes the manager. */
  feeDueToManager: number;
  /** rentTo "manager": what the manager still owes the owner (never below 0). */
  dueToOwner: number;
  remittances: {
    id: string;
    amount: number;
    method: string;
    reference: string;
    note: string;
    paidOn: string;
    status: string;
    disputeReason: string;
  }[];
}

export const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

const money = (value: number) => Math.round(value * 100) / 100;

/** The month's first and next month's first day, UTC. */
export function periodRange(period: string): { from: Date; to: Date } {
  const [y, m] = period.split("-").map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
}

export async function ownerStatement(appointment: {
  _id: unknown;
  propertyId: string;
  feePercent: number;
  rentTo: RentPayee;
  period: string;
}): Promise<OwnerStatement> {
  await connectToDatabase();
  const { period, propertyId } = appointment;
  const { from, to } = periodRange(period);

  const [invoices, tasks, remittances] = await Promise.all([
    Invoice.find({
      propertyId,
      period,
      status: { $nin: ["draft", "void"] },
      deletedAt: null,
    })
      .select("amountDue amountPaid rentAmount")
      .lean() as Promise<{ amountDue?: number; amountPaid?: number; rentAmount?: number }[]>,
    Task.find({
      propertyId,
      status: "done",
      completedAt: { $gte: from.toISOString(), $lt: to.toISOString() },
      "cost.payer": "owner",
    })
      .select("cost.labourAmount cost.materialsAmount")
      .lean() as Promise<{ cost?: { labourAmount?: number; materialsAmount?: number } }[]>,
    Remittance.find({ appointmentId: String(appointment._id), period })
      .sort({ paidOn: -1 })
      .lean() as Promise<
      {
        _id: unknown;
        amount: number;
        method: string;
        reference?: string;
        note?: string;
        paidOn: Date;
        status: string;
        disputeReason?: string;
      }[]
    >,
  ]);

  let billed = 0;
  let collected = 0;
  let rentCollected = 0;
  for (const invoice of invoices) {
    const due = invoice.amountDue ?? 0;
    const paid = Math.max(0, invoice.amountPaid ?? 0);
    billed += due;
    collected += paid;
    // The rent share of what was paid, in proportion to the invoice's rent part.
    const rentShare = due > 0 ? Math.min(1, (invoice.rentAmount ?? due) / due) : 1;
    rentCollected += paid * rentShare;
  }
  const repairs = tasks.reduce(
    (sum, task) => sum + (task.cost?.labourAmount ?? 0) + (task.cost?.materialsAmount ?? 0),
    0,
  );
  const fee = (rentCollected * appointment.feePercent) / 100;
  const remitted = remittances
    .filter((r) => r.status !== "disputed")
    .reduce((sum, r) => sum + r.amount, 0);

  return {
    period,
    rentTo: appointment.rentTo,
    feePercent: appointment.feePercent,
    invoices: invoices.length,
    billed: money(billed),
    collected: money(collected),
    rentCollected: money(rentCollected),
    fee: money(fee),
    repairs: money(repairs),
    remitted: money(remitted),
    feeDueToManager: appointment.rentTo === "owner" ? money(fee) : 0,
    dueToOwner:
      appointment.rentTo === "manager"
        ? money(Math.max(0, collected - fee - repairs - remitted))
        : 0,
    remittances: remittances.map((r) => ({
      id: String(r._id),
      amount: r.amount,
      method: r.method,
      reference: r.reference ?? "",
      note: r.note ?? "",
      paidOn: new Date(r.paidOn).toISOString(),
      status: r.status,
      disputeReason: r.disputeReason ?? "",
    })),
  };
}
