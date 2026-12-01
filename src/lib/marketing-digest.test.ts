/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
const { sendMarketingEmail } = vi.hoisted(() => ({
  sendMarketingEmail: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/email", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/email")>();
  return { ...actual, isEmailConfigured: () => true, sendMarketingEmail };
});

import { runWeeklyDigest, unsubscribeUrl, verifyUnsubscribe } from "@/lib/marketing-digest";

const { user, property } = getModelStubs();
const A = "a".repeat(24);
const B = "b".repeat(24);
const MONDAY = new Date("2026-11-30T03:00:00Z");

describe("marketing email", () => {
  beforeEach(() => {
    resetModelStubs();
    sendMarketingEmail.mockClear();
  });

  it("unsubscribe links are signed per person and can't be reused for someone else", () => {
    const url = new URL(unsubscribeUrl(A));
    const token = url.searchParams.get("t") ?? "";
    expect(url.searchParams.get("u")).toBe(A);
    expect(verifyUnsubscribe(A, token)).toBe(true);
    expect(verifyUnsubscribe(B, token)).toBe(false);
    expect(verifyUnsubscribe(A, `${token}x`)).toBe(false);
    expect(verifyUnsubscribe(A, "")).toBe(false);
  });

  it("the digest only runs on Mondays", async () => {
    expect(await runWeeklyDigest(new Date("2026-12-01T03:00:00Z"))).toEqual({
      skipped: "not Monday",
    });
    expect(property.find).not.toHaveBeenCalled();
  });

  it("skips weeks with no new homes", async () => {
    property.find.mockReturnValue(buildQuery([]));
    expect(await runWeeklyDigest(MONDAY)).toEqual({ skipped: "no new homes" });
    expect(user.find).not.toHaveBeenCalled();
  });

  it("emails only people who opted in, each with their own unsubscribe link", async () => {
    property.find.mockReturnValue(
      buildQuery([{ _id: A, title: "Kwa Derango", location: "Kitisuru", price: 30000 }]),
    );
    user.find.mockReturnValue(buildQuery([{ _id: B, email: "t@example.com" }]));
    const result = await runWeeklyDigest(MONDAY);
    expect(user.find.mock.calls[0][0]).toMatchObject({
      "settings.marketingEmails": true,
      isActive: true,
      isVerified: true,
    });
    expect(sendMarketingEmail).toHaveBeenCalledTimes(1);
    const sent = sendMarketingEmail.mock.calls[0][0];
    expect(sent.to).toBe("t@example.com");
    expect(sent.unsubscribeUrl).toContain(`u=${B}`);
    expect(sent.content).toContain("Kwa Derango");
    expect(result).toEqual({ homes: 1, sent: 1 });
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: B },
      { $set: { marketingDigestSentAt: MONDAY } },
    );
  });
});
