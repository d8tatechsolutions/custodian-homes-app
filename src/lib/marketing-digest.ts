import { createHmac, timingSafeEqual } from "node:crypto";
import { BRAND, getAppUrl } from "@/lib/brand";
import { formatMoney } from "@/lib/currency";
import { EMAIL_STYLE, escapeHtml, isEmailConfigured, sendMarketingEmail } from "@/lib/email";

import { translatorFor as emailT, isLanguage, type Language } from "@/lib/i18n";
import { plainText, type Translate } from "@/lib/i18n/plain";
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
  settings?: { language?: string };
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
    .select("email name settings.language")
    .limit(limit)
    .lean<Recipient[]>();
}

interface DigestHome {
  _id: unknown;
  title: string;
  location: string;
  price: number;
  currency?: string;
}

function digestContent(
  homes: (DigestHome & { vacant: number; total: number })[],
  t: Translate = plainText,
): string {
  const base = getAppUrl();
  const cards = homes
    .map((h) => {
      const units =
        h.total > 0
          ? ` · ${t("{vacant} of {total} units vacant", { vacant: h.vacant, total: h.total })}`
          : "";
      const from = t("from {price}/month", { price: escapeHtml(formatMoney(h.price, h.currency)) });
      return `<div style="${EMAIL_STYLE.card}"><a href="${base}/properties/${String(h._id)}" style="${EMAIL_STYLE.link}">${escapeHtml(h.title)}</a><p style="${EMAIL_STYLE.muted}">${escapeHtml(h.location)} · ${from}${units}</p></div>`;
    })
    .join("");
  const intro =
    homes.length === 1
      ? t("A home was listed on {brand} in the last 7 days.", { brand: escapeHtml(BRAND.name) })
      : t("{n} homes were listed on {brand} in the last 7 days.", {
          n: homes.length,
          brand: escapeHtml(BRAND.name),
        });
  return `
    <p style="${EMAIL_STYLE.heading}">${t("New homes this week")}</p>
    <p style="${EMAIL_STYLE.paragraph}">${intro}</p>
    ${cards}
    <div style="text-align: center; margin: 28px 0 0;"><a href="{{APP_URL}}" style="${EMAIL_STYLE.button}">${t("See all homes")}</a></div>`;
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
    .select("title location price currency")
    .sort({ createdAt: -1 })
    .limit(10)
    .lean<DigestHome[]>();
  if (homes.length === 0) return { skipped: "no new homes" };
  const counts = await unitCountsByProperty(homes.map((h) => String(h._id)));
  const withCounts = homes.map((h) => {
    const c = counts.get(String(h._id));
    return { ...h, vacant: c?.unitsVacant ?? 0, total: c?.unitsTotal ?? 0 };
  });
  // One version per language, built once.
  const versions = new Map<string, { content: string; text: string; subject: string }>();
  const versionFor = (language: Language) => {
    const cached = versions.get(language);
    if (cached) return cached;
    const t = emailT(language);
    const subject = t("New homes this week on {brand}", { brand: BRAND.name });
    const version = {
      subject,
      content: digestContent(withCounts, t),
      text: `${subject}:\n${withCounts
        .map((h) => `- ${h.title}, ${h.location}: ${getAppUrl()}/properties/${String(h._id)}`)
        .join("\n")}`,
    };
    versions.set(language, version);
    return version;
  };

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
    const language: Language = isLanguage(r.settings?.language) ? r.settings.language : "en";
    const version = versionFor(language);
    const ok = await sendMarketingEmail({
      to: r.email,
      subject: version.subject,
      content: version.content,
      text: version.text,
      linkUrl: `${getAppUrl()}/properties`,
      unsubscribeUrl: unsubscribeUrl(id),
      language,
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
  // The admin's own words stay as written; only the button follows the reader.
  const contentFor = (
    t: Translate,
  ) => `<p style="${EMAIL_STYLE.heading}">${escapeHtml(input.subject)}</p>${paragraphs}
    <div style="text-align: center; margin: 28px 0 0;"><a href="{{APP_URL}}" style="${EMAIL_STYLE.button}">${t("Open {brand}", { brand: escapeHtml(BRAND.name) })}</a></div>`;
  const recipients = await optedIn();
  let sent = 0;
  for (const r of recipients) {
    if (!r.email) continue;
    const language: Language = isLanguage(r.settings?.language) ? r.settings.language : "en";
    const ok = await sendMarketingEmail({
      to: r.email,
      subject: input.subject,
      content: contentFor(emailT(language)),
      text: input.message,
      linkUrl: getAppUrl(),
      unsubscribeUrl: unsubscribeUrl(String(r._id)),
      language,
    });
    if (ok) sent += 1;
  }
  return { sent, recipients: recipients.length, configured: true };
}
