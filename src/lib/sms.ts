/**
 * Text messages through Africa's Talking (decision 2026-12-01). Off until the
 * keys are set in Vercel (the project lead's call):
 *   AT_USERNAME   the Africa's Talking app username ("sandbox" for testing)
 *   AT_API_KEY    its API key
 *   AT_SENDER_ID  optional approved sender name, e.g. "CUSTODIAN"
 * Best effort: never throws, never blocks the request that triggered it.
 */
const LIVE_URL = "https://api.africastalking.com/version1/messaging";
const SANDBOX_URL = "https://api.sandbox.africastalking.com/version1/messaging";
/** One SMS segment; longer texts cost more and split badly on basic phones. */
export const SMS_MAX_LENGTH = 160;
const E164 = /^\+[1-9]\d{7,14}$/;

export function isSmsConfigured(): boolean {
  return Boolean(process.env.AT_USERNAME && process.env.AT_API_KEY);
}

/** Plain, single-line text cut to one segment. */
export function smsText(title: string, body: string): string {
  const text = `${title}: ${body}`.replace(/\s+/g, " ").trim();
  return text.length <= SMS_MAX_LENGTH ? text : `${text.slice(0, SMS_MAX_LENGTH - 1).trimEnd()}…`;
}

export async function sendSms(to: string, message: string): Promise<boolean> {
  if (!isSmsConfigured() || !E164.test(to) || !message) return false;
  const username = process.env.AT_USERNAME ?? "";
  const form = new URLSearchParams({ username, to, message: message.slice(0, SMS_MAX_LENGTH) });
  if (process.env.AT_SENDER_ID) form.set("from", process.env.AT_SENDER_ID);
  try {
    const res = await fetch(username === "sandbox" ? SANDBOX_URL : LIVE_URL, {
      method: "POST",
      headers: {
        apiKey: process.env.AT_API_KEY ?? "",
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      console.warn(`[sms] Africa's Talking answered ${res.status}`);
      return false;
    }
    const body = (await res.json().catch(() => null)) as {
      SMSMessageData?: { Recipients?: Array<{ status?: string }> };
    } | null;
    return body?.SMSMessageData?.Recipients?.[0]?.status === "Success";
  } catch {
    console.warn("[sms] send failed");
    return false;
  }
}
