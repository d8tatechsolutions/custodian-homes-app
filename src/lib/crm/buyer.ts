import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { CrmError } from "@/lib/crm/actor";
import { buyerDefects, listSnags } from "@/lib/crm/aftercare";
import { checklist, requiredDocuments } from "@/lib/crm/documents";
import { statementOf } from "@/lib/crm/money";
import { isSalesTitle } from "@/lib/crm/permissions";
import { connectToDatabase } from "@/lib/mongoose";
import { getTeamOwnerId } from "@/lib/team-membership";
import { SalesClient } from "@/models/crm/Sales";
import { Development, Reservation } from "@/models/Development";
import { User } from "@/models/User";

/**
 * The buyer's side of a development purchase (CRM phase 6): payment schedule,
 * receipts and statement, demand notes, documents to send, the sale agreement's
 * progress, finance steps, snags to sign off, keys, defects and, once the
 * project is complete, the service-charge information.
 */

/** Who may upload sale papers and photos: the developer, sales staff, and buyers with a booking. */
export async function mayUploadSalesDocs(userId: string): Promise<boolean> {
  await connectToDatabase();
  const user = (await User.findById(userId)
    .select("role accountType isActive staffTitle")
    .lean()) as {
    role?: string;
    accountType?: string;
    isActive?: boolean;
    staffTitle?: string;
  } | null;
  if (!user?.isActive) return false;
  if (user.role === "admin" && user.accountType === "developer") return true;
  if (user.role === "caretaker" && isSalesTitle(user.staffTitle)) {
    return Boolean(await getTeamOwnerId(userId));
  }
  return Boolean(
    await Reservation.exists({ buyerUserId: userId, status: { $in: ["confirmed", "sold"] } }),
  );
}

/**
 * Links a member account to the developer's client file with the buyer code
 * from the offer letter. The account's email or mobile must also match the
 * file, so a code alone is never enough.
 */
export async function claimPurchase(userId: string, code: string): Promise<{ linked: number }> {
  await connectToDatabase();
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(clean)) throw new CrmError("Check the buyer code", 400);
  const [user, client] = await Promise.all([
    User.findById(userId).select("email phone role isActive emailVerifiedAt").lean() as Promise<{
      email?: string;
      phone?: string;
      role?: string;
      isActive?: boolean;
      emailVerifiedAt?: Date | null;
    } | null>,
    SalesClient.findOne({ claimCode: clean }).lean() as Promise<{
      _id: unknown;
      userId?: string;
      email?: string;
      phones?: string[];
    } | null>,
  ]);
  if (!user?.isActive) throw new CrmError("Unauthorized", 401);
  if (user.role !== "member" && user.role !== "tenant") {
    throw new CrmError("Sign in with a member account to see your purchase.", 403);
  }
  const emailMatch =
    Boolean(user.email && user.emailVerifiedAt) &&
    user.email?.toLowerCase() === client?.email?.toLowerCase();
  const phoneMatch = Boolean(user.phone) && (client?.phones ?? []).includes(user.phone ?? "");
  if (!client || !(emailMatch || phoneMatch)) {
    throw new CrmError("That code does not match your account's email or mobile number.", 404);
  }
  if (client.userId && client.userId !== userId) {
    throw new CrmError("This purchase is already linked to another account.", 409);
  }
  await SalesClient.updateOne({ _id: client._id }, { $set: { userId } });
  const result = await Reservation.updateMany(
    { clientId: String(client._id), buyerUserId: "" },
    { $set: { buyerUserId: userId } },
  );
  await recordAudit({
    actor: { userId, role: user.role ?? "member" },
    action: "crm.purchase_claimed",
    entityType: "sales_client",
    entityId: String(client._id),
  });
  return { linked: result?.modifiedCount ?? 0 };
}

/** Everything the buyer sees about one purchase. */
export async function buyerPurchaseDetail(buyerUserId: string, reservationId: string) {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(reservationId) || !buyerUserId)
    throw new CrmError("Purchase not found", 404);
  const row = (await Reservation.findOne({ _id: reservationId, buyerUserId }).lean()) as {
    _id: unknown;
    developerId: string;
    developmentId: string;
    clientId?: string;
    status: string;
    planType?: string;
    documents?: Parameters<typeof checklist>[0];
    conveyancing?: { stage?: string; history?: { stage: string; at: Date }[] };
    finance?: { lender?: string; stage?: string; amount?: number };
    agreementDueAt?: Date | null;
    agreementSignedAt?: Date | null;
    keysHandedAt?: Date | null;
    demandNotes?: { number: string; at: Date; overdue: number; payBy: Date }[];
  } | null;
  if (!row) throw new CrmError("Purchase not found", 404);
  const live = row.status === "confirmed" || row.status === "sold";
  const [client, project] = await Promise.all([
    row.clientId && Types.ObjectId.isValid(row.clientId)
      ? (SalesClient.findById(row.clientId).select("kind").lean() as Promise<{
          kind?: string;
        } | null>)
      : Promise.resolve(null),
    Development.findById(row.developmentId)
      .select("status completedAt serviceCharge")
      .lean() as Promise<{
      status: string;
      completedAt?: Date | null;
      serviceCharge?: {
        monthlyAmount?: number;
        covers?: string;
        managedBy?: string;
        contactPhone?: string;
        contactEmail?: string;
        documents?: { name: string; fileKey: string }[];
      };
    } | null>,
  ]);
  const statement = live ? await statementOf(row.developerId, reservationId) : null;
  const complete =
    Boolean(project?.completedAt) ||
    project?.status === "completed" ||
    project?.status === "handed_over";
  return {
    id: reservationId,
    status: row.status,
    statement,
    documents: live
      ? checklist(
          row.documents ?? [],
          requiredDocuments({
            clientKind: client?.kind ?? "person",
            planType: row.planType ?? "instalments",
          }),
        )
      : [],
    conveyancing: {
      stage: row.conveyancing?.stage ?? "",
      history: (row.conveyancing?.history ?? []).map((h) => ({
        stage: h.stage,
        at: new Date(h.at).toISOString(),
      })),
    },
    finance: row.finance?.lender
      ? {
          lender: row.finance.lender,
          stage: row.finance.stage ?? "",
          amount: row.finance.amount ?? 0,
        }
      : null,
    agreementDueAt: row.agreementDueAt ? new Date(row.agreementDueAt).toISOString() : null,
    agreementSignedAt: row.agreementSignedAt ? new Date(row.agreementSignedAt).toISOString() : null,
    keysHandedAt: row.keysHandedAt ? new Date(row.keysHandedAt).toISOString() : null,
    demandNotes: (row.demandNotes ?? []).map((n) => ({
      number: n.number,
      at: new Date(n.at).toISOString(),
      overdue: n.overdue,
      payBy: new Date(n.payBy).toISOString(),
    })),
    snags: live ? await listSnags(reservationId) : [],
    defects: (await buyerDefects(buyerUserId)).filter((d) => d.reservationId === reservationId),
    serviceCharge:
      complete && project?.serviceCharge
        ? {
            monthlyAmount: project.serviceCharge.monthlyAmount ?? 0,
            covers: project.serviceCharge.covers ?? "",
            managedBy: project.serviceCharge.managedBy ?? "",
            contactPhone: project.serviceCharge.contactPhone ?? "",
            contactEmail: project.serviceCharge.contactEmail ?? "",
            documents: project.serviceCharge.documents ?? [],
          }
        : null,
  };
}
