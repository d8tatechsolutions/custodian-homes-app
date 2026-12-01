import { createHmac, timingSafeEqual } from "node:crypto";
import { BRAND, getAppUrl } from "@/lib/brand";
import { EMAIL_STYLE, escapeHtml, isEmailConfigured, sendMarketingEmail } from "@/lib/email";
import { formatKES } from "@/lib/format";
import { getJwtSecret } from "@/lib/jwt";
import { unitCountsByProperty } from "@/lib/unit-counts";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

/**
 * Marketing email (decision 2026-12-01): only for people who switched
 * "Marketing emails" on. Two kinds:
 * - a weekly digest of homes listed in the last 7 days (Mondays, by the daily job);
 * - one-off announcements a system admin writes.
 * Every email carries a signed one-click unsubscribe link.
 */
const DAY_MS = 86_400_000;
/** Per run: keeps a run inside the function's time limit; the rest go next run. */
export const MARKETING_BATCH = 300;

function unsubscribeSignature(userId: string): string {
  return createHmac("sha256", getJwtSecret()).update(`unsubscribe:${userId}`).digest("base64url");
}

export function unsubscribeUrl(userId: string): string {
  const params = new URLSearchParams({ u: userId, t: unsubscribeSignature(userId) });
  return `${getAppUrl()}/api/v1/marketing/unsubscribe?${params.toString()}`;
}

/** True when `token` was made for `userId` by this server. */
export function verifyUnsubscribe(userId: string, token: string): boolean {
  if (!userId || !token) return false;
  const expected = Buffer.from(unsubscribeSignature(userId));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

interface Recipient {
  _id: unknown;
  email?: string;
  name?: string;
}

/** Signed-up, active, verified people with an email who opted in. */
async function optedIn(extra: Record<string, unknown> = {}, limit = MARKETING_BATCH) {
  return User.find({
    "settings.marketingEmails": true,
    isActive: true,
    isVerified: true,
    email: { $exists: true, $nin: [null, ""] },
    ...extra,
  })
    .select("email name")
    .limit(limit)
    .lean<Recipient[]>();
}

interface DigestHome {
  _id: unknown;
  title: string;
  location: string;
  price: number;
}

function digestContent(homes: (DigestHome & { vacant: number; total: number })[]): string {
  const base = getAppUrl();
  const cards = homes
    .map((h) => {
      const units = h.total > 0 ? ` · ${h.vacant} of ${h.total} units vacant` : "";
      return `<div style="${EMAIL_STYLE.card}"><a href="${base}/properties/${String(h._id)}" style="${EMAIL_STYLE.link}">${escapeHtml(h.title)}</a><p style="${EMAIL_STYLE.muted}">${escapeHtml(h.location)} · from ${escapeHtml(formatKES(h.price))}/month${units}</p></div>`;
    })
    .join("");
  return `
    <p style="${EMAIL_STYLE.heading}">New homes this week</p>
    <p style="${EMAIL_STYLE.paragraph}">${homes.length === 1 ? "A home was" : `${homes.length} homes were`} listed on ${escapeHtml(BRAND.name)} in the last 7 days.</p>
    ${cards}
    <div style="text-align: center; margin: 28px 0 0;"><a href="{{APP_URL}}" style="${EMAIL_STYLE.button}">See all homes</a></div>`;
}

/**
 * Monday's digest. Skips other days, weeks with no new homes, and anyone who
 * already got one in the last 6 days (the job may run twice).
 */
export async function runWeeklyDigest(now = new Date()) {
  if (now.getUTCDay() !== 1) return { skipped: "not Monday" };
  if (!isEmailConfigured()) return { skipped: "email not configured" };
  const homes = await Property.find({
    published: true,
    status: "available",
    createdAt: { $gte: new Date(now.getTime() - 7 * DAY_MS) },
  })
    .select("title location price")
    .sort({ createdAt: -1 })
    .limit(10)
    .lean<DigestHome[]>();
  if (homes.length === 0) return { skipped: "no new homes" };
  const counts = await unitCountsByProperty(homes.map((h) => String(h._id)));
  const withCounts = homes.map((h) => {
    const c = counts.get(String(h._id));
    return { ...h, vacant: c?.unitsVacant ?? 0, total: c?.unitsTotal ?? 0 };
  });
  const content = digestContent(withCounts);
  const text = `New homes this week on ${BRAND.name}:\n${withCounts
    .map((h) => `- ${h.title}, ${h.location}: ${getAppUrl()}/properties/${String(h._id)}`)
    .join("\n")}`;

  const recipients = await optedIn({
    $or: [
      { marketingDigestSentAt: { $exists: false } },
      { marketingDigestSentAt: { $lt: new Date(now.getTime() - 6 * DAY_MS) } },
    ],
  });
  let sent = 0;
  for (const r of recipients) {
    if (!r.email) continue;
    const id = String(r._id);
    const ok = await sendMarketingEmail({
      to: r.email,
      subject: `New homes this week on ${BRAND.name}`,
      content,
      text,
      linkUrl: `${getAppUrl()}/properties`,
      unsubscribeUrl: unsubscribeUrl(id),
    });
    if (ok) {
      sent += 1;
      await User.updateOne({ _id: r._id }, { $set: { marketingDigestSentAt: now } });
    }
  }
  return { homes: homes.length, sent };
}

export interface AnnouncementInput {
  subject: string;
  message: string;
}

/** A system admin's one-off email to everyone who opted in (first batch). */
export async function sendMarketingAnnouncement(input: AnnouncementInput) {
  if (!isEmailConfigured()) return { sent: 0, recipients: 0, configured: false };
  const paragraphs = input.message
    .split(/\n{2,}/)
    .map((p) => `<p style="${EMAIL_STYLE.paragraph}">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const content = `<p style="${EMAIL_STYLE.heading}">${escapeHtml(input.subject)}</p>${paragraphs}
    <div style="text-align: center; margin: 28px 0 0;"><a href="{{APP_URL}}" style="${EMAIL_STYLE.button}">Open ${escapeHtml(BRAND.name)}</a></div>`;
  const recipients = await optedIn();
  let sent = 0;
  for (const r of recipients) {
    if (!r.email) continue;
    const ok = await sendMarketingEmail({
      to: r.email,
      subject: input.subject,
      content,
      text: input.message,
      linkUrl: getAppUrl(),
      unsubscribeUrl: unsubscribeUrl(String(r._id)),
    });
    if (ok) sent += 1;
  }
  return { sent, recipients: recipients.length, configured: true };
}
