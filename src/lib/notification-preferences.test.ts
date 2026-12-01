import { describe, expect, it } from "vitest";
import { wantsEmail, wantsSms } from "@/lib/notification-preferences";

describe("notification preferences", () => {
  it("older accounts with no settings get email as before", () => {
    expect(wantsEmail(null, "invoice:paid")).toBe(true);
    expect(wantsEmail({ role: "admin", settings: null }, "invoice:paid")).toBe(true);
  });

  it("Email notifications off stops every email", () => {
    const r = { role: "tenant", settings: { emailNotifications: false } };
    expect(wantsEmail(r, "chat:reply")).toBe(false);
    expect(wantsEmail(r, "complaint:status-changed")).toBe(false);
  });

  it("the role switch stops only that role's alert emails", () => {
    const owner = { role: "admin", settings: { moderationReminders: false } };
    expect(wantsEmail(owner, "invoice:overdue")).toBe(false);
    expect(wantsEmail(owner, "chat:reply")).toBe(true);
    const tenant = { role: "tenant", settings: { moderationReminders: false } };
    expect(wantsEmail(tenant, "complaint:status-changed")).toBe(false);
    expect(wantsEmail(tenant, "invoice:overdue")).toBe(true);
  });

  it("SMS only for urgent types, and only when not switched off", () => {
    expect(wantsSms(null, "invoice:paid")).toBe(true);
    expect(wantsSms(null, "chat:reply")).toBe(false);
    expect(wantsSms({ settings: { smsNotifications: false } }, "invoice:overdue")).toBe(false);
  });
});
