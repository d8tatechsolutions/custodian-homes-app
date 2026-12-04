import { describe, expect, it } from "vitest";
import { findSection, SETTINGS_SECTIONS, sectionHref } from "@/components/settings/settings-config";

describe("settings sections", () => {
  it("every account has profile, security, notifications and language", () => {
    for (const sections of Object.values(SETTINGS_SECTIONS)) {
      const keys = sections.map((s) => s.key);
      expect(keys.slice(0, 4)).toEqual(["profile", "security", "notifications", "language"]);
    }
  });

  it("owner accounts have Verification; nobody else does (decision 2026-12-03)", () => {
    expect(findSection("admin", "verification")).not.toBeNull();
    for (const role of ["member", "tenant", "custodian", "caretaker", "broker"] as const) {
      expect(findSection(role, "verification")).toBeNull();
    }
  });

  it("payments are for owners; team for custodians and caretakers", () => {
    expect(findSection("admin", "payments")).not.toBeNull();
    expect(findSection("tenant", "payments")).toBeNull();
    expect(findSection("custodian", "team")).not.toBeNull();
    expect(findSection("caretaker", "team")).not.toBeNull();
    expect(findSection("admin", "team")).toBeNull();
  });

  it("unknown sections and link-only sections have no sub-page", () => {
    expect(findSection("tenant", "billing")).toBeNull();
    expect(findSection("broker", "business")).toBeNull();
    const business = SETTINGS_SECTIONS.broker.find((s) => s.key === "business");
    expect(business && sectionHref("broker", business)).toBe("/dashboard/broker/profile");
  });

  it("every signed-in account can install the app from Settings", () => {
    for (const role of Object.keys(SETTINGS_SECTIONS) as Array<keyof typeof SETTINGS_SECTIONS>) {
      expect(findSection(role, "app")).not.toBeNull();
    }
  });
});
