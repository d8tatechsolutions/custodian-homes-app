import { createHmac, timingSafeEqual } from "node:crypto";
import { Types } from "mongoose";
import { recordAudit } from "@/lib/audit-records";
import { BRAND, getAppUrl } from "@/lib/brand";
import { type CrmActor, CrmError, requireCan } from "@/lib/crm/actor";
import { leadScope } from "@/lib/crm/leads";
import { EMAIL_STYLE, escapeHtml, sanitizeHeader, sendEmail } from "@/lib/email";
import { getJwtSecret } from "@/lib/jwt";
import { connectToDatabase } from "@/lib/mongoose";
import { isSmsConfigured, SMS_MAX_LENGTH, sendSms } from "@/lib/sms";
import { BulkMessage, ContactOptOut, MessageLog, MessageTemplate } from "@/models/crm/Messages";
import { SalesClient, SalesLead } from "@/models/crm/Sales";
import { Development, Reservation } from "@/models/Development";

/**
 * Bulk email and SMS for developers (CRM phase 5, decision 2026-12-10).
 *
 * - Email goes out from info@ in small batches (decision: "Keep info@ for now").
 * - SMS goes through Africa's Talking and is off until its keys are set.
 * - Marketing reaches only people who agreed to it and are not on the
 *   developer's do-not-contact list; every message carries an opt-out link
 *   (email) or "STOP" line (SMS). Service messages go to buyers only.
 */

/** Per run per message: small batches keep the mail server and the run time safe. */
export const BULK_BATCH = 40;
export const MESSAGES_PATH = "/dashboard/admin/sales/messages";

// ------------------------------------------------------------------ opt-out links

function optOutSignature(developerId: string, contact: string, channel: string): string {
  return createHmac("sha256", getJwtSecret())
    .update(`crm-optout:${developerId}:${channel}:${contact.toLowerCase()}`)
    .digest("base64url");
}

export function optOutUrl(developerId: string, contact: string, channel: "email" | "sms"): string {
  const params = new URLSearchParams({
    d: developerId,
    c: contact.toLowerCase(),
    ch: channel,
    t: optOutSignature(developerId, contact, channel),
  });
  return `${getAppUrl()}/api/v1/crm/opt-out?${params.toString()}`;
}

export function verifyOptOut(input: { d: string; c: string; ch: string; t: string }): boolean {
  if (!input.d || !input.c || !input.t || (input.ch !== "email" && input.ch !== "sms"))
    return false;
  const expected = Buffer.from(optOutSignature(input.d, input.c, input.ch));
  const given = Buffer.from(input.t);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export async function optOut(input: {
  developerId: string;
  contact: string;
  channel: "email" | "sms";
  reason?: string;
}): Promise<void> {
  await connectToDatabase();
  await ContactOptOut.updateOne(
    {
      developerId: input.developerId,
      contact: input.contact.toLowerCase(),
      channel: input.channel,
    },
    { $setOnInsert: { reason: input.reason ?? "" } },
    { upsert: true },
  );
  // Their leads and client files no longer agree to marketing.
  const field = input.channel === "email" ? "email" : "phone";
  await SalesLead.updateMany(
    { developerId: input.developerId, [field]: input.contact.toLowerCase() },
    { $set: { marketingConsent: false } },
  );
  await SalesClient.updateMany(
    {
      developerId: input.developerId,
      ...(input.channel === "email"
        ? { email: input.contact.toLowerCase() }
        : { phones: input.contact }),
    },
    { $set: { marketingConsent: false } },
  );
}

// ------------------------------------------------------------------ one-off service email

function emailHtml(text: string, footer: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => `<p style="${EMAIL_STYLE.paragraph}">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<!doctype html><html><body style="font-family: Arial, sans-serif; background:#f6f7f9; padding:24px;"><div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;">${paragraphs}<p style="${EMAIL_STYLE.muted}">${footer}</p></div></body></html>`;
}

/** A plain email sent at most once per key (reminders to buyers without accounts). */
export async function sendPlainEmail(input: {
  developerId: string;
  to: string;
  dedupeKey: string;
  subject: string;
  text: string;
}): Promise<boolean> {
  await connectToDatabase();
  try {
    await MessageLog.create({ developerId: input.developerId, key: input.dedupeKey, to: input.to });
  } catch (error) {
    if (error && typeof error === "object" && (error as { code?: number }).code === 11000) {
      return false;
    }
    throw error;
  }
  const developer = (await import("@/models/User")).User;
  const owner = (await developer.findById(input.developerId).select("name").lean()) as {
    name?: string;
  } | null;
  const footer = escapeHtml(`${owner?.name ?? ""} · ${BRAND.name}`.replace(/^ · /, ""));
  const ok = await sendEmail({
    to: input.to,
    subject: sanitizeHeader(input.subject),
    html: emailHtml(input.text, footer),
    text: `${input.text}\n\n${owner?.name ?? BRAND.name}`,
  });
  await MessageLog.updateOne({ key: input.dedupeKey }, { $set: { sent: ok } });
  return ok;
}

// ------------------------------------------------------------------ templates

export async function listTemplates(actor: CrmActor) {
  requireCan(actor, "messages_bulk");
  await connectToDatabase();
  return (await MessageTemplate.find({ developerId: actor.developerId })
    .sort({ name: 1 })
    .lean()) as {
    _id: unknown;
    name: string;
    channel: "email" | "sms";
    subject: string;
    body: string;
  }[];
}

export async function saveTemplate(
  actor: CrmActor,
  input: { id?: string; name: string; channel: "email" | "sms"; subject?: string; body: string },
): Promise<{ id: string }> {
  requireCan(actor, "messages_bulk");
  await connectToDatabase();
  const data = {
    name: input.name,
    channel: input.channel,
    subject: input.channel === "email" ? (input.subject ?? "") : "",
    body: input.body,
  };
  if (input.id) {
    const result = await MessageTemplate.updateOne(
      { _id: input.id, developerId: actor.developerId },
      { $set: data },
    );
    if ((result?.matchedCount ?? 0) === 0) throw new CrmError("Template not found", 404);
    return { id: input.id };
  }
  const created = (await MessageTemplate.create({
    developerId: actor.developerId,
    ...data,
  })) as { _id: unknown };
  return { id: String(created._id) };
}

export async function deleteTemplate(actor: CrmActor, id: string): Promise<void> {
  requireCan(actor, "messages_bulk");
  await connectToDatabase();
  await MessageTemplate.deleteOne({ _id: id, developerId: actor.developerId });
}

// ------------------------------------------------------------------ audiences

export interface Audience {
  /** leads: from the lead lists; buyers: clients with a booking. */
  who: "leads" | "buyers";
  developmentId?: string;
  stages?: string[];
  tags?: string[];
}

interface Recipient {
  leadId: string;
  clientId: string;
  name: string;
  to: string;
  project: string;
}

/** Fills {name} and {project}. */
export function fillTemplate(body: string, values: { name: string; project: string }): string {
  return body.replace(/\{name\}/g, values.name).replace(/\{project\}/g, values.project);
}

async function audienceOf(
  actor: CrmActor,
  channel: "email" | "sms",
  purpose: "marketing" | "service",
  audience: Audience,
): Promise<{ recipients: Recipient[]; skipped: number }> {
  await connectToDatabase();
  const projects = (await Development.find({ developerId: actor.developerId })
    .select("name")
    .lean()) as { _id: unknown; name: string }[];
  const projectName = new Map(projects.map((p) => [String(p._id), p.name]));
  const raw: (Recipient & { consent: boolean })[] = [];

  if (audience.who === "leads") {
    if (purpose !== "marketing") throw new CrmError("Messages to leads are marketing.", 400);
    const query: Record<string, unknown> = { ...leadScope(actor), open: true };
    if (audience.developmentId) query.developmentId = audience.developmentId;
    if (audience.stages?.length) query.stage = { $in: audience.stages };
    if (audience.tags?.length) query.tags = { $in: audience.tags };
    const leads = (await SalesLead.find(query)
      .select("name phone email developmentId clientId marketingConsent")
      .limit(5000)
      .lean()) as {
      _id: unknown;
      name: string;
      phone: string;
      email?: string;
      developmentId: string;
      clientId?: string;
      marketingConsent?: boolean;
    }[];
    for (const lead of leads) {
      const to = channel === "email" ? (lead.email ?? "") : lead.phone;
      if (!to) continue;
      raw.push({
        leadId: String(lead._id),
        clientId: lead.clientId ?? "",
        name: lead.name,
        to,
        project: projectName.get(lead.developmentId) ?? "",
        consent: Boolean(lead.marketingConsent),
      });
    }
  } else {
    const query: Record<string, unknown> = {
      developerId: actor.developerId,
      status: { $in: ["confirmed", "sold"] },
    };
    if (audience.developmentId) query.developmentId = audience.developmentId;
    const bookings = (await Reservation.find(query)
      .select("clientId developmentId")
      .limit(5000)
      .lean()) as { clientId?: string; developmentId: string }[];
    const ids = [...new Set(bookings.map((b) => b.clientId ?? ""))].filter((id) =>
      Types.ObjectId.isValid(id),
    );
    const clients = (await SalesClient.find({ _id: { $in: ids }, developerId: actor.developerId })
      .select("name phones email marketingConsent")
      .lean()) as {
      _id: unknown;
      name: string;
      phones: string[];
      email?: string;
      marketingConsent?: boolean;
    }[];
    const projectOf = new Map(bookings.map((b) => [b.clientId ?? "", b.developmentId]));
    for (const client of clients) {
      const to = channel === "email" ? (client.email ?? "") : (client.phones[0] ?? "");
      if (!to) continue;
      raw.push({
        leadId: "",
        clientId: String(client._id),
        name: client.name,
        to,
        project: projectName.get(projectOf.get(String(client._id)) ?? "") ?? "",
        consent: Boolean(client.marketingConsent),
      });
    }
  }

  const optedOut = new Set(
    (
      (await ContactOptOut.find({
        developerId: actor.developerId,
        channel,
        contact: { $in: raw.map((r) => r.to.toLowerCase()) },
      })
        .select("contact")
        .lean()) as { contact: string }[]
    ).map((o) => o.contact),
  );
  const seen = new Set<string>();
  const recipients: Recipient[] = [];
  let skipped = 0;
  for (const r of raw) {
    const key = r.to.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    // Marketing: consent needed; anyone who opted out is skipped for any purpose.
    if (optedOut.has(key) || (purpose === "marketing" && !r.consent)) {
      skipped += 1;
      continue;
    }
    recipients.push({
      leadId: r.leadId,
      clientId: r.clientId,
      name: r.name,
      to: r.to,
      project: r.project,
    });
  }
  return { recipients, skipped };
}

/** How many people a message would reach (and how many are skipped), before sending. */
export async function previewAudience(
  actor: CrmActor,
  input: { channel: "email" | "sms"; purpose: "marketing" | "service"; audience: Audience },
): Promise<{ count: number; skipped: number; smsOff: boolean }> {
  requireCan(actor, "messages_bulk");
  const { recipients, skipped } = await audienceOf(
    actor,
    input.channel,
    input.purpose,
    input.audience,
  );
  return {
    count: recipients.length,
    skipped,
    smsOff: input.channel === "sms" && !isSmsConfigured(),
  };
}

/** Queues a bulk message; the daily job (and the Send now button) works it in small batches. */
export async function queueBulkMessage(
  actor: CrmActor,
  input: {
    channel: "email" | "sms";
    purpose: "marketing" | "service";
    subject?: string;
    body: string;
    audience: Audience;
  },
): Promise<{ id: string; count: number; skipped: number }> {
  requireCan(actor, "messages_bulk");
  if (input.channel === "sms" && !isSmsConfigured()) {
    throw new CrmError("Text messages are not switched on yet.", 409);
  }
  if (input.channel === "email" && !input.subject?.trim()) throw new CrmError("Add a subject", 400);
  const { recipients, skipped } = await audienceOf(
    actor,
    input.channel,
    input.purpose,
    input.audience,
  );
  if (recipients.length === 0) throw new CrmError("Nobody to send to.", 400);
  const created = (await BulkMessage.create({
    developerId: actor.developerId,
    channel: input.channel,
    purpose: input.purpose,
    subject: input.subject ?? "",
    body: input.body,
    audience: input.audience,
    recipients: recipients.map((r) => ({
      leadId: r.leadId,
      clientId: r.clientId,
      name: `${r.name}\u0000${r.project}`,
      to: r.to,
    })),
    createdByUserId: actor.userId,
  })) as { _id: unknown };
  await recordAudit({
    actor: { userId: actor.userId, role: actor.kind },
    action: "crm.bulk_message_queued",
    entityType: "bulk_message",
    entityId: String(created._id),
    after: { channel: input.channel, purpose: input.purpose, count: recipients.length, skipped },
  });
  return { id: String(created._id), count: recipients.length, skipped };
}

export async function listBulkMessages(actor: CrmActor) {
  requireCan(actor, "messages_bulk");
  await connectToDatabase();
  const rows = (await BulkMessage.find({ developerId: actor.developerId })
    .select("channel purpose subject body status createdAt doneAt recipients.status")
    .sort({ createdAt: -1 })
    .limit(100)
    .lean()) as {
    _id: unknown;
    channel: string;
    purpose: string;
    subject?: string;
    body: string;
    status: string;
    createdAt?: Date;
    doneAt?: Date | null;
    recipients: { status: string }[];
  }[];
  return rows.map((r) => ({
    id: String(r._id),
    channel: r.channel,
    purpose: r.purpose,
    subject: r.subject ?? "",
    body: r.body.slice(0, 300),
    status: r.status,
    createdAt: new Date(r.createdAt ?? Date.now()).toISOString(),
    total: r.recipients.length,
    sent: r.recipients.filter((x) => x.status === "sent").length,
    failed: r.recipients.filter((x) => x.status === "failed").length,
    queued: r.recipients.filter((x) => x.status === "queued").length,
  }));
}

export async function cancelBulkMessage(actor: CrmActor, id: string): Promise<void> {
  requireCan(actor, "messages_bulk");
  await connectToDatabase();
  const result = await BulkMessage.updateOne(
    { _id: id, developerId: actor.developerId, status: { $in: ["queued", "sending"] } },
    { $set: { status: "cancelled", doneAt: new Date() } },
  );
  if ((result?.modifiedCount ?? 0) === 0)
    throw new CrmError("This message can't be stopped now.", 409);
}

// ------------------------------------------------------------------ the queue

const CLAIM_MS = 10 * 60_000;

/** Works queued messages: each run claims a message and sends one small batch of it. */
export async function runBulkMessages(now: Date, budgetMs = 20_000): Promise<{ sent: number }> {
  await connectToDatabase();
  const started = Date.now();
  let sent = 0;
  while (Date.now() - started < budgetMs) {
    const message = (await BulkMessage.findOneAndUpdate(
      {
        status: { $in: ["queued", "sending"] },
        $or: [{ claimedAt: null }, { claimedAt: { $lte: new Date(now.getTime() - CLAIM_MS) } }],
      },
      { $set: { status: "sending", claimedAt: new Date() } },
      { new: true, sort: { createdAt: 1 } },
    ).lean()) as {
      _id: unknown;
      developerId: string;
      channel: "email" | "sms";
      purpose: "marketing" | "service";
      subject: string;
      body: string;
      recipients: { to: string; name: string; status: string }[];
    } | null;
    if (!message) break;
    const developer = (await (
      await import("@/models/User")
    ).User.findById(message.developerId)
      .select("name")
      .lean()) as { name?: string } | null;
    const from = developer?.name ?? BRAND.name;
    const batch = message.recipients
      .map((r, index) => ({ ...r, index }))
      .filter((r) => r.status === "queued")
      .slice(0, BULK_BATCH);
    for (const r of batch) {
      const [name, project] = r.name.split("\u0000");
      const text = fillTemplate(message.body, { name: name ?? "", project: project ?? "" });
      let ok = false;
      if (message.channel === "email") {
        const unsubscribe = optOutUrl(message.developerId, r.to, "email");
        ok = await sendEmail({
          to: r.to,
          subject: sanitizeHeader(
            fillTemplate(message.subject, { name: name ?? "", project: project ?? "" }),
          ),
          html: emailHtml(
            text,
            `${escapeHtml(from)} · <a href="${escapeHtml(unsubscribe)}">Unsubscribe</a>`,
          ),
          text: `${text}\n\n${from}\nUnsubscribe: ${unsubscribe}`,
          headers:
            message.purpose === "marketing"
              ? {
                  "List-Unsubscribe": `<${unsubscribe}>`,
                  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
                }
              : undefined,
        });
      } else {
        const stop = message.purpose === "marketing" ? " STOP: reply STOP" : "";
        ok = await sendSms(r.to, `${text.slice(0, SMS_MAX_LENGTH - stop.length)}${stop}`);
      }
      await BulkMessage.updateOne(
        { _id: message._id },
        {
          $set: {
            [`recipients.${r.index}.status`]: ok ? "sent" : "failed",
            [`recipients.${r.index}.sentAt`]: ok ? new Date() : null,
          },
        },
      );
      if (ok) sent += 1;
    }
    const left = message.recipients.filter((r) => r.status === "queued").length - batch.length;
    await BulkMessage.updateOne(
      { _id: message._id, status: "sending" },
      left > 0
        ? { $set: { claimedAt: null } }
        : { $set: { status: "done", doneAt: new Date(), claimedAt: null } },
    );
    if (left > 0) break; // One batch per run per message keeps sending gentle.
  }
  return { sent };
}
