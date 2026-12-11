import { isIP } from "node:net";
import nodemailer from "nodemailer";
import { BRAND, getAppUrl } from "@/lib/brand";
import { formatMoney } from "@/lib/currency";
import { type Language, languageOfTranslator, localeFor, translatorFor } from "@/lib/i18n";
import { plainText, type Translate } from "@/lib/i18n/plain";
import { maskEmail, maskEmailsInText } from "@/lib/mask-email";
import { roleLabel as displayRole } from "@/lib/role-labels";
import { formatPeriod } from "./format";

/** A translator for one email's recipient (English when not known). */
export const emailT = translatorFor;
const languageOf = languageOfTranslator;
const strong = (value: string) => `<strong>${value}</strong>`;

/**
 * Strips CR/LF and other control characters from a value destined for an email
 * header (subject lines). Header injection requires a line break — replacing
 * control chars with a space neutralizes it without mangling normal text.
 */
export function sanitizeHeader(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: deliberately strips CR/LF/control chars that could inject email headers.
  return value.replace(/[\r\n\u0000-\u001f]/g, " ");
}

/** HTML-escapes a user-controlled value before it is interpolated into an email body. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function isEmailConfigured(): boolean {
  return Boolean(process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASS);
}

function unquote(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function emailDomain(value: string): string {
  const match = value.match(/@([^\s>]+)/);
  return match?.[1]?.toLowerCase() ?? "";
}

const FQDN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Resolves EMAIL_HOST to the client identity Nodemailer sends in EHLO. */
function resolveSmtpHello(value: string): string | null {
  const hostname = value.trim().replace(/\.$/, "").toLowerCase();
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejects CR/LF and control chars in the EHLO identity.
  if (!hostname || hostname.length > 253 || /[\r\n\u0000-\u001f]/.test(hostname)) {
    return null;
  }
  const ipCore =
    hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (isIP(ipCore) !== 0) return null;
  return FQDN_PATTERN.test(hostname) ? hostname : null;
}

function createTransporter() {
  const host = process.env.EMAIL_HOST;
  if (!isEmailConfigured() || !host) {
    console.warn(
      "[email] SMTP is not configured. Email delivery is disabled for this environment.",
    );
    return null;
  }

  const port = Number(process.env.EMAIL_PORT ?? "587");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(
      "[email] EMAIL_PORT must be an integer between 1 and 65535; email delivery is disabled.",
    );
    return null;
  }

  const name = resolveSmtpHello(host);
  if (!name) {
    console.error(
      "[email] EMAIL_HOST must be a DNS hostname (IP literals and single-label hosts are rejected); email delivery is disabled.",
    );
    return null;
  }

  const secure = process.env.EMAIL_SECURE === "true" || port === 465;
  const user = unquote(process.env.EMAIL_USER ?? "");
  const pass = unquote(process.env.EMAIL_PASS ?? "");

  if (process.env.EMAIL_SECURE === "true" && port !== 465) {
    console.warn(
      "[email] EMAIL_SECURE=true with a port other than 465; implicit TLS on this port may fail. Prefer port 465 or leave EMAIL_SECURE unset.",
    );
  }

  const from = process.env.EMAIL_FROM;
  if (from) {
    const fromDomain = emailDomain(unquote(from));
    const userDomain = emailDomain(user);
    if (fromDomain && userDomain && fromDomain !== userDomain) {
      console.warn(
        "[email] EMAIL_FROM domain differs from EMAIL_USER domain; check sender alignment with your provider.",
      );
    }
  }

  return nodemailer.createTransport({
    name,
    host,
    port,
    secure,
    requireTLS: port !== 465,
    auth: {
      user,
      pass,
    },
    pool: false,
    maxConnections: 1,
    maxMessages: 1,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
  });
}

function getTransporter() {
  return createTransporter();
}

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  /** Extra headers, e.g. List-Unsubscribe on marketing email. */
  headers?: Record<string, string>;
  /** Files sent with the email (PDF invoices and receipts, INV-9). */
  attachments?: EmailAttachment[];
}

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

function logEmailSendFailure(options: EmailOptions, error: unknown): void {
  const details: Record<string, string> = {
    recipient: maskEmail(options.to),
    subject: options.subject,
  };
  if (error && typeof error === "object") {
    const smtpError = error as { code?: unknown; response?: unknown; command?: unknown };
    if (typeof smtpError.code === "string") details.code = smtpError.code;
    if (typeof smtpError.response === "string") {
      details.response = maskEmailsInText(smtpError.response);
    }
    if (typeof smtpError.command === "string") details.command = smtpError.command;
  }
  console.error("[email] Send failed", details);
}

export async function sendEmail(options: EmailOptions): Promise<boolean> {
  if (!isEmailConfigured()) {
    console.warn(
      "[email] Skipping send for %s because SMTP is not configured.",
      maskEmail(options.to),
    );
    return false;
  }

  try {
    const transporter = getTransporter();
    if (!transporter) return false;

    const info = await transporter.sendMail({
      from: process.env.EMAIL_FROM
        ? unquote(process.env.EMAIL_FROM)
        : `${BRAND.name} <${BRAND.emails.info}>`,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
      replyTo: options.replyTo,
      headers: options.headers,
      attachments: options.attachments,
    });
    console.log("Email sent:", info.messageId);
    return true;
  } catch (error) {
    logEmailSendFailure(options, error);
    return false;
  }
}

// The site's terracotta (theme colour #AD4829), so emails match the app.
const BRAND_COLOR = "#AD4829";
const BRAND_COLOR_LIGHT = "#C9613A";
const SECONDARY_COLOR = "#64748b";
const BACKGROUND_COLOR = "#f8fafc";
const CARD_BACKGROUND = "#ffffff";
const BORDER_COLOR = "#e2e8f0";
const TEXT_PRIMARY = "#1e293b";
const TEXT_SECONDARY = "#475569";

function createTextFooter(recipientEmail: string, t: Translate = plainText): string {
  return `\n\n${t("This email was sent to {email}. If you didn't request this, please ignore this email or contact support at {support}.", { email: recipientEmail, support: BRAND.emails.info })}\n\n© ${new Date().getFullYear()} ${BRAND.name}. ${t("All rights reserved.")}`;
}

function createEmailTemplate(
  content: string,
  recipientEmail: string,
  t: Translate = plainText,
): string {
  const lang = languageOf(t);
  return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>${BRAND.name}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
</head>
<body style="margin: 0; padding: 0; background-color: ${BACKGROUND_COLOR}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: ${BACKGROUND_COLOR};">
    <tr>
      <td align="center" style="padding: 40px 20px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; background-color: ${CARD_BACKGROUND}; border-radius: 12px; border: 1px solid ${BORDER_COLOR}; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1);">
          <!-- Header -->
          <tr>
            <td style="background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); padding: 32px 24px; text-align: center;">
              <div style="display: inline-block; width: 56px; height: 56px; background-color: rgba(255, 255, 255, 0.2); border-radius: 16px; text-align: center; line-height: 56px;">
                <span style="font-size: 24px; font-weight: 700; color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">CH</span>
              </div>
              <h1 style="margin: 16px 0 0; color: #ffffff; font-size: 24px; font-weight: 700; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">${BRAND.name}</h1>
              <p style="margin: 8px 0 0; color: rgba(255, 255, 255, 0.9); font-size: 14px; font-weight: 400;">${t("Where home begins")}</p>
            </td>
          </tr>
          
          <!-- Content -->
          <tr>
            <td style="padding: 40px 32px;">
              ${content}
            </td>
          </tr>
          
          <!-- Divider -->
          <tr>
            <td style="padding: 0 32px 24px;">
              <hr style="border: none; border-top: 1px solid ${BORDER_COLOR}; margin: 0;">
            </td>
          </tr>
          
          <!-- Footer -->
          <tr>
            <td style="padding: 0 32px 32px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-top: 1px solid ${BORDER_COLOR}; padding-top: 24px;">
                <tr>
                  <td style="text-align: center; padding-bottom: 16px;">
                    <p style="margin: 0 0 8px; font-size: 13px; color: ${SECONDARY_COLOR}; font-weight: 500;">${BRAND.name}</p>
                    <p style="margin: 0; font-size: 12px; color: ${SECONDARY_COLOR}; line-height: 1.6;">${t("This email was sent to {email}. If you didn't request this, please ignore this email or contact support at {support}.", { email: "<strong>{{EMAIL}}</strong>", support: BRAND.emails.info })}</p>
                  </td>
                </tr>
                <tr>
                  <td style="text-align: center;">
                    <p style="margin: 0; font-size: 11px; color: ${SECONDARY_COLOR}; opacity: 0.7;">&copy; ${new Date().getFullYear()} ${BRAND.name}. ${t("All rights reserved.")}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.replace("{{EMAIL}}", () => escapeHtml(recipientEmail));
}

function createVerificationContent(name: string, t: Translate = plainText): string {
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi {name},", { name: strong(escapeHtml(name)) })}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("Welcome to {brand}! We're excited to have you on board. To get started, please verify your email address by clicking the button below:", { brand: BRAND.name })}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{VERIFY_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; box-shadow: 0 4px 14px 0 rgba(173, 72, 41, 0.35); transition: all 0.2s ease;">${t("Verify Your Email")}</a>
    </div>
    <p style="margin: 24px 0 0; font-size: 14px; color: ${SECONDARY_COLOR}; line-height: 1.6; text-align: center;">${t("Or copy and paste this link into your browser:")}<br><span style="word-break: break-all; color: ${BRAND_COLOR}; font-size: 13px;">{{VERIFY_URL}}</span></p>
    <div style="margin-top: 32px; padding: 16px; background-color: ${BACKGROUND_COLOR}; border-radius: 8px; border: 1px solid ${BORDER_COLOR};">
      <p style="margin: 0; font-size: 13px; color: ${SECONDARY_COLOR}; line-height: 1.6;"><strong>⏱ ${t("This link expires in 24 hours.")}</strong> ${t("If it expires, you can request a new verification email from the app.")}</p>
    </div>
    <p style="margin: 24px 0 0; font-size: 14px; color: ${SECONDARY_COLOR}; line-height: 1.6;">${t("If you didn't create an account with {brand}, you can safely ignore this email.", { brand: BRAND.name })}</p>
  `;
}

function createPasswordResetContent(name: string, t: Translate = plainText): string {
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi {name},", { name: strong(escapeHtml(name)) })}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("We received a request to reset your password for your {brand} account. Click the button below to create a new password:", { brand: BRAND.name })}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{RESET_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; box-shadow: 0 4px 14px 0 rgba(173, 72, 41, 0.35);">${t("Reset Your Password")}</a>
    </div>
    <p style="margin: 24px 0 0; font-size: 14px; color: ${SECONDARY_COLOR}; line-height: 1.6; text-align: center;">${t("Or copy and paste this link into your browser:")}<br><span style="word-break: break-all; color: ${BRAND_COLOR}; font-size: 13px;">{{RESET_URL}}</span></p>
    <div style="margin-top: 32px; padding: 16px; background-color: #fef2f2; border-radius: 8px; border: 1px solid #fecaca;">
      <p style="margin: 0; font-size: 13px; color: #991b1b; line-height: 1.6;"><strong>⚠ ${t("Security notice:")}</strong> ${t("This link expires in 1 hour. If you didn't request a password reset, please ignore this email and your password will remain unchanged.")}</p>
    </div>
  `;
}

function createWelcomeContent(name: string, role: string, t: Translate = plainText): string {
  // Shown with the same names users see in the app (e.g. admin -> "Owner").
  const roleLabel = escapeHtml(t(displayRole(role)));
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi {name},", { name: strong(escapeHtml(name)) })}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("Welcome to {brand}! Your email has been verified and your account is now active as a {role}.", { brand: BRAND.name, role: strong(roleLabel) })}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("You can now access your dashboard and start managing your properties, applications, and more.")}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}/dashboard" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; box-shadow: 0 4px 14px 0 rgba(173, 72, 41, 0.35);">${t("Go to Dashboard")}</a>
    </div>
    <p style="margin: 24px 0 0; font-size: 14px; color: ${SECONDARY_COLOR}; line-height: 1.6;">${t("If you have any questions, our support team is here to help.")}</p>
  `;
}

function renderTemplate(
  content: string,
  url: string,
  recipientEmail: string,
  t: Translate = plainText,
): string {
  const safeUrl = escapeHtml(url);
  const filledContent = content.replace(/{{VERIFY_URL}}|{{RESET_URL}}|{{APP_URL}}/g, () => safeUrl);
  return createEmailTemplate(filledContent, recipientEmail, t);
}

export interface SendNotificationEmailOptions {
  to: string;
  subjectPrefix: string;
  content: string;
  text: string;
  linkUrl: string;
  /** The recipient's language (layout and footer follow it). */
  language?: Language | null;
  attachments?: EmailAttachment[];
}

/**
 * Best-effort notification email. `content` must only use the `{{APP_URL}}`
 * placeholder — callers pass the absolute deep link as `linkUrl`. The subject
 * is the sanitized `subjectPrefix` from `uniqueSubject`.
 */
export async function sendNotificationEmail(
  options: SendNotificationEmailOptions,
): Promise<boolean> {
  const t = emailT(options.language);
  const html = renderTemplate(options.content, options.linkUrl, options.to, t);
  return sendEmail({
    to: options.to,
    subject: uniqueSubject(options.subjectPrefix),
    html,
    text: `${options.text}${createTextFooter(options.to, t)}`,
    attachments: options.attachments,
  });
}

/**
 * The email for a notice that has no email of its own: its text and a button
 * to the page it links to, in the recipient’s language.
 */
export function createSimpleNoticeContent(body: string, t: Translate = plainText): string {
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi there,")}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${escapeHtml(body).replace(/\n/g, "<br><br>")}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">${t("Open {brand}", { brand: BRAND.name })}</a>
    </div>`;
}

export interface NotificationLeadContentInput {
  invoiceNumber?: string;
  period: string;
  amountDue?: number;
  amountPaid?: number;
  /** Missing = KES. */
  currency?: string;
}

export function createInvoicePaidContent(
  input: NotificationLeadContentInput,
  t: Translate = plainText,
): string {
  const amount = formatMoney(input.amountPaid ?? input.amountDue ?? 0, input.currency);
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi there,")}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("We're confirming receipt of your payment of {amount} for {period}.", { amount: strong(amount), period: strong(escapeHtml(formatPeriod(input.period))) })}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">${t("View Invoice")}</a>
    </div>
    <p style="margin: 24px 0 0; font-size: 14px; color: ${SECONDARY_COLOR}; line-height: 1.6;">${t("Invoice {number}", { number: strong(escapeHtml(input.invoiceNumber ?? "")) })} · ${amount} · ${escapeHtml(formatPeriod(input.period))}</p>
  `;
}

export function createInvoicePaidStaffContent(
  input: NotificationLeadContentInput,
  t: Translate = plainText,
): string {
  const amount = formatMoney(input.amountPaid ?? input.amountDue ?? 0, input.currency);
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi there,")}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("A payment of {amount} was recorded for invoice {number} for {period}.", { amount: strong(amount), number: strong(escapeHtml(input.invoiceNumber ?? "")), period: strong(escapeHtml(formatPeriod(input.period))) })}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">${t("View Invoice")}</a>
    </div>
  `;
}

export function createOverdueContent(
  input: NotificationLeadContentInput,
  t: Translate = plainText,
): string {
  const amount = formatMoney(input.amountDue ?? 0, input.currency);
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi there,")}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("Your invoice {number} for {period} ({amount}) is now overdue.", { number: strong(escapeHtml(input.invoiceNumber ?? "")), period: strong(escapeHtml(formatPeriod(input.period))), amount })}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">${t("Pay Now")}</a>
    </div>
    <p style="margin: 24px 0 0; font-size: 14px; color: ${SECONDARY_COLOR}; line-height: 1.6;">${t("Please arrange payment as soon as possible to keep your account in good standing.")}</p>
  `;
}

export interface LeaseExpiryContentInput {
  daysUntil: number;
  endDate?: Date;
  rentAmount?: number;
  /** Missing = KES. */
  currency?: string;
}

export function createLeaseExpiryContent(
  input: LeaseExpiryContentInput,
  t: Translate = plainText,
): string {
  const when = input.endDate
    ? new Date(input.endDate).toLocaleDateString(localeFor(languageOf(t)), {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : t("soon");
  const period = input.daysUntil === 1 ? t("1 day") : t("{n} days", { n: input.daysUntil });
  const rent =
    input.rentAmount != null
      ? ` (${t("{amount}/month", { amount: formatMoney(input.rentAmount, input.currency) })})`
      : "";
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi there,")}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("Your lease ends in {period} ({when}){rent}. Let us know if you'd like to renew.", { period: strong(period), when, rent })}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">${t("View Lease")}</a>
    </div>
  `;
}

export interface ComplaintStatusContentInput {
  subject: string;
  status: string;
}

export function createComplaintStatusContent(
  input: ComplaintStatusContentInput,
  t: Translate = plainText,
): string {
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi there,")}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("Your complaint {subject} is now {status}.", { subject: `"${strong(escapeHtml(input.subject))}"`, status: strong(escapeHtml(t(input.status))) })}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">${t("View Complaint")}</a>
    </div>
  `;
}

export interface AnnouncementContentInput {
  title: string;
  body: string;
}

export function createAnnouncementContent(
  input: AnnouncementContentInput,
  t: Translate = plainText,
): string {
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi there,")}</p>
    <p style="margin: 0 0 8px; font-size: 15px; color: ${TEXT_PRIMARY}; line-height: 1.6; font-weight: 600;">${escapeHtml(input.title)}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${escapeHtml(input.body)}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">${t("View Announcement")}</a>
    </div>
  `;
}

export function uniqueSubject(subject: string): string {
  return sanitizeHeader(subject);
}

export async function sendVerificationEmail(
  email: string,
  token: string,
  name: string,
  language?: Language | null,
): Promise<boolean> {
  const t = emailT(language);
  const verifyUrl = `${getAppUrl()}/auth/verify?token=${token}`;
  const content = createVerificationContent(name, t);
  const html = renderTemplate(content, verifyUrl, email, t);
  const text =
    `${t("Hi {name},", { name })}\n\n${t("Welcome to {brand}! We're excited to have you on board. To get started, please verify your email address by clicking the button below:", { brand: BRAND.name })} ${verifyUrl}\n\n` +
    `${t("This link expires in 24 hours.")} ${t("If it expires, you can request a new verification email from the app.")}\n\n` +
    t("If you didn't create an account with {brand}, you can safely ignore this email.", {
      brand: BRAND.name,
    }) +
    createTextFooter(email, t);

  return sendEmail({
    to: email,
    subject: uniqueSubject(t("Verify your email - {brand}", { brand: BRAND.name })),
    html,
    text,
  });
}

export async function sendPasswordResetEmail(
  email: string,
  token: string,
  name: string,
  language?: Language | null,
): Promise<boolean> {
  const t = emailT(language);
  const resetUrl = `${getAppUrl()}/auth/reset-password?token=${token}`;
  const content = createPasswordResetContent(name, t);
  const html = renderTemplate(content, resetUrl, email, t);
  const text =
    `${t("Hi {name},", { name })}\n\n${t("We received a request to reset your password for your {brand} account. Click the button below to create a new password:", { brand: BRAND.name })} ${resetUrl}\n\n` +
    `${t("Security notice:")} ${t("This link expires in 1 hour. If you didn't request a password reset, please ignore this email and your password will remain unchanged.")}` +
    createTextFooter(email, t);

  return sendEmail({
    to: email,
    subject: uniqueSubject(t("Reset your password - {brand}", { brand: BRAND.name })),
    html,
    text,
  });
}

function createAccountExistsContent(
  name: string,
  resetUrl: string,
  t: Translate = plainText,
): string {
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi {name},", { name: strong(escapeHtml(name)) })}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("Someone tried to create a {brand} account with this email address. You already have an account, so no new one was created and nothing about your account was changed.", { brand: BRAND.name })}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; box-shadow: 0 4px 14px 0 rgba(173, 72, 41, 0.35);">${t("Sign in")}</a>
    </div>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("Forgot your password?")} <a href="${resetUrl}" style="color: ${BRAND_COLOR}; font-weight: 600;">${t("Reset it here")}</a>.</p>
    <p style="margin: 24px 0 0; font-size: 14px; color: ${SECONDARY_COLOR}; line-height: 1.6;">${t("If this wasn't you, you can safely ignore this email.")}</p>
  `;
}

/**
 * Sent when someone signs up with an email that already has an account. The
 * sign-up form answers the same way as for a new address, so the form never
 * reveals which emails are registered; the inbox owner hears about it here.
 */
export async function sendAccountExistsEmail(
  email: string,
  name: string,
  language?: Language | null,
): Promise<boolean> {
  const t = emailT(language);
  const appUrl = getAppUrl();
  const signInUrl = `${appUrl}/auth`;
  const resetUrl = `${appUrl}/auth/forgot-password`;
  const html = renderTemplate(createAccountExistsContent(name, resetUrl, t), signInUrl, email, t);
  const text =
    `${t("Hi {name},", { name })}\n\n${t("Someone tried to create a {brand} account with this email address. You already have an account, so no new one was created and nothing about your account was changed.", { brand: BRAND.name })}\n\n` +
    `${t("Sign in")}: ${signInUrl}\n${t("Forgot your password?")} ${t("Reset it here")}: ${resetUrl}\n\n${t("If this wasn't you, you can safely ignore this email.")}` +
    createTextFooter(email, t);

  return sendEmail({
    to: email,
    subject: uniqueSubject(t("You already have an account - {brand}", { brand: BRAND.name })),
    html,
    text,
  });
}

function inviteRoleCopy(role: string, t: Translate = plainText): string {
  const brand = { brand: BRAND.name };
  return role === "caretaker"
    ? t(
        "You've been added as a caretaker at {brand}. You can now help manage properties, tenants, and day-to-day operations once your account is active.",
        brand,
      )
    : role === "custodian"
      ? t(
          "You've been added as a custodian at {brand}. You can now help manage properties and units on behalf of an owner once your account is active.",
          brand,
        )
      : role === "broker"
        ? t(
            "You've been added as a verified broker at {brand}. Once your account is active you can request to list properties, share listings and track your commissions.",
            brand,
          )
        : t(
            "You've been added as a tenant at {brand}. You can now view your lease, invoices, and announcements once your account is active.",
            brand,
          );
}

function createInviteContent(name: string, role: string, t: Translate = plainText): string {
  return `
    <p style="margin: 0 0 16px; font-size: 16px; color: ${TEXT_PRIMARY}; line-height: 1.6;">${t("Hi {name},", { name: strong(escapeHtml(name)) })}</p>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${inviteRoleCopy(role, t)}</p>
    <div style="text-align: center; margin: 32px 0;">
      <a href="{{APP_URL}}" style="display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 600; font-size: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; box-shadow: 0 4px 14px 0 rgba(173, 72, 41, 0.35);">${t("Verify your email")}</a>
    </div>
    <p style="margin: 0 0 24px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;">${t("Click the link above to verify your email and activate your account. You'll then set your password and complete your profile.")}</p>
    <p style="margin: 24px 0 0; font-size: 14px; color: ${SECONDARY_COLOR}; line-height: 1.6;">${t("If you weren't expecting this invitation, you can safely ignore this email.")}</p>
  `;
}

export async function sendInviteEmail(
  email: string,
  name: string,
  role: string,
  token?: string,
  language?: Language | null,
): Promise<boolean> {
  const t = emailT(language);
  const appUrl = getAppUrl();
  // Magic-link style invite: a single-use verification token takes the invitee
  // straight to the verify page, which activates the account and signs them in.
  const verifyUrl = token
    ? `${appUrl}/auth/verify?token=${token}&invited=1`
    : `${appUrl}/auth?invited=1&email=${encodeURIComponent(email)}&role=${role}`;
  const content = createInviteContent(name, role, t);
  const html = renderTemplate(content, verifyUrl, email, t);
  const text =
    `${t("Hi {name},", { name })}\n\n${inviteRoleCopy(role, t)}\n\n` +
    `${t("Click the link above to verify your email and activate your account. You'll then set your password and complete your profile.")} ${verifyUrl}\n\n` +
    t("If you weren't expecting this invitation, you can safely ignore this email.") +
    createTextFooter(email, t);

  return sendEmail({
    to: email,
    subject: uniqueSubject(t("You've been invited to {brand}", { brand: BRAND.name })),
    html,
    text,
  });
}

export async function sendWelcomeEmail(
  email: string,
  name: string,
  role: string,
  language?: Language | null,
): Promise<boolean> {
  const t = emailT(language);
  const appUrl = getAppUrl();
  const content = createWelcomeContent(name, role, t);
  const html = renderTemplate(content, appUrl, email, t);
  const text =
    `${t("Hi {name},", { name })}\n\n${t("Welcome to {brand}! Your email has been verified and your account is now active as a {role}.", { brand: BRAND.name, role: t(displayRole(role)) })}\n\n` +
    `${t("You can now access your dashboard and start managing your properties, applications, and more.")} ${appUrl}/dashboard\n\n` +
    t("If you have any questions, our support team is here to help.") +
    createTextFooter(email, t);

  return sendEmail({
    to: email,
    subject: uniqueSubject(t("Welcome to {brand} - Your account is active", { brand: BRAND.name })),
    html,
    text,
  });
}

export interface ContactMessageInput {
  name: string;
  email: string;
  subject: string;
  message: string;
}

export async function sendContactMessage(input: ContactMessageInput): Promise<boolean> {
  const safeName = escapeHtml(input.name);
  const safeEmail = escapeHtml(input.email);
  const safeSubject = escapeHtml(input.subject);
  const safeMessage = escapeHtml(input.message).replace(/\n/g, "<br />");

  const html = `
    <div style="font-family: sans-serif; line-height: 1.6; color: #1f2937;">
      <h2 style="margin: 0 0 12px;">New contact form submission</h2>
      <p><strong>Name:</strong> ${safeName}</p>
      <p><strong>Email:</strong> ${safeEmail}</p>
      <p><strong>Subject:</strong> ${safeSubject}</p>
      <hr style="margin: 16px 0; border: none; border-top: 1px solid #e5e7eb;" />
      <p style="white-space: pre-wrap;">${safeMessage}</p>
    </div>
  `;
  const text = `New contact form submission\n\nName: ${input.name}\nEmail: ${input.email}\nSubject: ${input.subject}\n\n${input.message}`;

  return sendEmail({
    to: BRAND.emails.support,
    replyTo: input.email,
    subject: `[Contact] ${sanitizeHeader(input.subject)}`,
    html,
    text,
  });
}

export interface MarketingEmailInput {
  to: string;
  subject: string;
  /** Inner HTML (already escaped); `{{APP_URL}}` is replaced by `linkUrl`. */
  content: string;
  text: string;
  linkUrl: string;
  unsubscribeUrl: string;
  language?: Language | null;
}

/**
 * Marketing email (weekly listings digest, admin announcements): only to people
 * who switched Marketing emails on, always with a one-click unsubscribe link in
 * the body and in the List-Unsubscribe headers (RFC 8058).
 */
export async function sendMarketingEmail(input: MarketingEmailInput): Promise<boolean> {
  const t = emailT(input.language);
  const unsubscribe = `
    <p style="margin: 32px 0 0; font-size: 12px; color: ${SECONDARY_COLOR}; line-height: 1.6; text-align: center;">${t("You get this because Marketing emails are on in your {brand} settings.", { brand: escapeHtml(BRAND.name) })} <a href="${escapeHtml(input.unsubscribeUrl)}" style="color: ${SECONDARY_COLOR};">${t("Unsubscribe")}</a></p>`;
  return sendEmail({
    to: input.to,
    subject: sanitizeHeader(input.subject),
    html: renderTemplate(input.content + unsubscribe, input.linkUrl, input.to, t),
    text: `${input.text}

${t("Unsubscribe")}: ${input.unsubscribeUrl}${createTextFooter(input.to, t)}`,
    headers: {
      "List-Unsubscribe": `<${input.unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}

/** Building blocks for marketing content, in the same style as the other emails. */
export const EMAIL_STYLE = {
  heading: `margin: 0 0 16px; font-size: 18px; font-weight: 600; color: ${TEXT_PRIMARY};`,
  paragraph: `margin: 0 0 16px; font-size: 15px; color: ${TEXT_SECONDARY}; line-height: 1.6;`,
  muted: `margin: 0; font-size: 13px; color: ${SECONDARY_COLOR}; line-height: 1.5;`,
  card: `margin: 0 0 12px; padding: 14px 16px; border: 1px solid ${BORDER_COLOR}; border-radius: 10px;`,
  link: `color: ${BRAND_COLOR}; font-weight: 600; text-decoration: none;`,
  button: `display: inline-block; background: linear-gradient(135deg, ${BRAND_COLOR} 0%, ${BRAND_COLOR_LIGHT} 100%); color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 10px; font-weight: 600; font-size: 15px;`,
};
