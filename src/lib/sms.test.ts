/** @vitest-environment node */
import { afterEach, describe, expect, it, vi } from "vitest";
import { isSmsConfigured, SMS_MAX_LENGTH, sendSms, smsText } from "@/lib/sms";

describe("SMS (Africa's Talking)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("is off, and sends nothing, until the keys are set", async () => {
    vi.stubEnv("AT_USERNAME", "");
    vi.stubEnv("AT_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(isSmsConfigured()).toBe(false);
    expect(await sendSms("+254712345678", "hi")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends one segment to a valid number and reads the result", async () => {
    vi.stubEnv("AT_USERNAME", "custodian");
    vi.stubEnv("AT_API_KEY", "key");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ SMSMessageData: { Recipients: [{ status: "Success" }] } }),
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendSms("+254712345678", "x".repeat(300))).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.africastalking.com/version1/messaging");
    const body = new URLSearchParams(init.body);
    expect(body.get("to")).toBe("+254712345678");
    expect(body.get("message")).toHaveLength(SMS_MAX_LENGTH);
    expect(init.headers.apiKey).toBe("key");
  });

  it("never texts a number that is not in international form", async () => {
    vi.stubEnv("AT_USERNAME", "custodian");
    vi.stubEnv("AT_API_KEY", "key");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendSms("0712345678", "hi")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("builds a single-line text within one segment", () => {
    expect(smsText("Rent overdue", "Invoice  INV-1\nis due")).toBe(
      "Rent overdue: Invoice INV-1 is due",
    );
    expect(smsText("T", "y".repeat(400))).toHaveLength(SMS_MAX_LENGTH);
  });
});
