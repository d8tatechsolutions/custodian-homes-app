import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { getAppUrl } from "@/lib/brand";
import { type CrmActor, CrmError, requireCan } from "@/lib/crm/actor";
import { connectToDatabase } from "@/lib/mongoose";
import { SalesCampaign, SalesClient, SalesLead } from "@/models/crm/Sales";
import { Development, Reservation } from "@/models/Development";

/**
 * Marketing campaigns (CRM phase 2): each has a tracked link (/p/<code>) that
 * opens the project and tags the leads it brings, a budget and what was spent,
 * so the developer sees cost per lead and sales per campaign.
 */

const MONEY = (value: number) => Math.round(value * 100) / 100;

/** The project's own link; `?b=<broker id>` makes it a broker's link. */
export function projectLink(developmentId: string, brokerUserId?: string): string {
  return `${getAppUrl()}/p/${developmentId}${brokerUserId ? `?b=${brokerUserId}` : ""}`;
}

export function campaignLink(code: string): string {
  return `${getAppUrl()}/p/${code}`;
}

export interface CampaignInput {
  name: string;
  developmentId: string;
  channel: string;
  startsAt?: Date | null;
  endsAt?: Date | null;
  budget?: number;
  spent?: number;
  status?: "active" | "ended";
}

export async function saveCampaign(
  actor: CrmActor,
  input: CampaignInput & { id?: string },
): Promise<{ id: string; code: string }> {
  requireCan(actor, "campaigns_manage");
  await connectToDatabase();
  const project = await Development.exists({
    _id: input.developmentId,
    developerId: actor.developerId,
  });
  if (!project) throw new CrmError("Project not found", 404);
  const data = {
    name: input.name,
    developmentId: input.developmentId,
    channel: input.channel,
    startsAt: input.startsAt ?? null,
    endsAt: input.endsAt ?? null,
    budget: MONEY(input.budget ?? 0),
    spent: MONEY(input.spent ?? 0),
    status: input.status ?? "active",
  };
  if (input.id) {
    const row = (await SalesCampaign.findOneAndUpdate(
      { _id: input.id, developerId: actor.developerId },
      { $set: data },
      { new: true },
    ).lean()) as { code: string } | null;
    if (!row) throw new CrmError("Campaign not found", 404);
    return { id: input.id, code: row.code };
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = randomBytes(5).toString("base64url").replace(/[-_]/g, "x").slice(0, 7);
    try {
      const created = (await SalesCampaign.create({
        developerId: actor.developerId,
        ...data,
        code,
      })) as { _id: unknown };
      await recordAudit({
        actor: { userId: actor.userId, role: actor.kind },
        action: "crm.campaign_created",
        entityType: "sales_campaign",
        entityId: String(created._id),
        after: data,
      });
      return { id: String(created._id), code };
    } catch (error) {
      if (!(error && typeof error === "object" && (error as { code?: number }).code === 11000)) {
        throw error;
      }
    }
  }
  throw new CrmError("Try again", 409);
}

export interface CampaignView {
  id: string;
  name: string;
  developmentId: string;
  projectName: string;
  channel: string;
  status: "active" | "ended";
  startsAt: string | null;
  endsAt: string | null;
  budget: number;
  spent: number;
  link: string;
  leads: number;
  booked: number;
  salesValue: number;
  costPerLead: number;
  costPerSale: number;
}

/** Campaigns with leads, bookings and sales they brought, and what each cost. */
export async function listCampaigns(actor: CrmActor): Promise<CampaignView[]> {
  requireCan(actor, "campaigns_manage");
  await connectToDatabase();
  const rows = (await SalesCampaign.find({ developerId: actor.developerId })
    .sort({ status: 1, createdAt: -1 })
    .lean()) as {
    _id: unknown;
    name: string;
    developmentId?: string;
    channel: string;
    status: "active" | "ended";
    startsAt?: Date | null;
    endsAt?: Date | null;
    budget?: number;
    spent?: number;
    code: string;
  }[];
  const ids = rows.map((r) => String(r._id));
  const leads = (await SalesLead.find({ developerId: actor.developerId, campaignId: { $in: ids } })
    .select("campaignId phone developmentId")
    .lean()) as { campaignId: string; phone: string; developmentId: string }[];
  // A sale counts for a campaign when the buyer's phone came in as its lead.
  const clients = (await SalesClient.find({
    developerId: actor.developerId,
    phones: { $in: leads.map((l) => l.phone) },
  })
    .select("phones")
    .lean()) as { _id: unknown; phones: string[] }[];
  const bookings = (await Reservation.find({
    developerId: actor.developerId,
    clientId: { $in: clients.map((c) => String(c._id)) },
    status: { $in: ["confirmed", "sold"] },
  })
    .select("clientId developmentId price")
    .lean()) as { clientId: string; developmentId: string; price: number }[];
  const phonesOf = new Map(clients.map((c) => [String(c._id), c.phones]));
  const projects = (await Development.find({
    _id: { $in: rows.map((r) => r.developmentId).filter((id) => id && Types.ObjectId.isValid(id)) },
  })
    .select("name")
    .lean()) as { _id: unknown; name: string }[];
  const projectName = new Map(projects.map((p) => [String(p._id), p.name]));
  return rows.map((r) => {
    const id = String(r._id);
    const own = leads.filter((l) => l.campaignId === id);
    const phones = new Set(own.map((l) => l.phone));
    const sales = bookings.filter(
      (b) =>
        b.developmentId === r.developmentId &&
        (phonesOf.get(b.clientId) ?? []).some((p) => phones.has(p)),
    );
    const spent = r.spent ?? 0;
    return {
      id,
      name: r.name,
      developmentId: r.developmentId ?? "",
      projectName: projectName.get(r.developmentId ?? "") ?? "",
      channel: r.channel,
      status: r.status,
      startsAt: r.startsAt ? new Date(r.startsAt).toISOString() : null,
      endsAt: r.endsAt ? new Date(r.endsAt).toISOString() : null,
      budget: r.budget ?? 0,
      spent,
      link: campaignLink(r.code),
      leads: own.length,
      booked: sales.length,
      salesValue: MONEY(sales.reduce((s, b) => s + b.price, 0)),
      costPerLead: own.length ? MONEY(spent / own.length) : 0,
      costPerSale: sales.length ? MONEY(spent / sales.length) : 0,
    };
  });
}
