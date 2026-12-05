import { describe, expect, it } from "vitest";
import {
  findKycPage,
  findSection,
  kycHref,
  kycPages,
  movedSectionHref,
  SETTINGS_SECTIONS,
} from "@/components/settings/settings-config";

describe("settings sections", () => {
  it("every account starts with Profile, Identity & verification, security, notifications and language", () => {
    for (const sections of Object.values(SETTINGS_SECTIONS)) {
      const keys = sections.map((s) => s.key);
      expect(keys.slice(0, 5)).toEqual(["profile", "kyc", "security", "notifications", "language"]);
    }
  });

  it("Verification and Business are no longer sections of their own (decision 2026-12-05)", () => {
    for (const role of Object.keys(SETTINGS_SECTIONS) as Array<keyof typeof SETTINGS_SECTIONS>) {
      expect(findSection(role, "verification")).toBeNull();
      expect(findSection(role, "business")).toBeNull();
    }
  });

  it("payments are for owners; team for custodians and caretakers", () => {
    expect(findSection("admin", "payments")).not.toBeNull();
    expect(findSection("tenant", "payments")).toBeNull();
    expect(findSection("custodian", "team")).not.toBeNull();
    expect(findSection("caretaker", "team")).not.toBeNull();
    expect(findSection("admin", "team")).toBeNull();
  });

  it("unknown sections have no sub-page", () => {
    expect(findSection("tenant", "billing")).toBeNull();
  });

  it("every signed-in account can install the app from Settings", () => {
    for (const role of Object.keys(SETTINGS_SECTIONS) as Array<keyof typeof SETTINGS_SECTIONS>) {
      expect(findSection(role, "app")).not.toBeNull();
    }
  });
});

describe("Identity & verification pages", () => {
  it("everyone has ID number and Email and mobile; owners add Documents, brokers Business", () => {
    expect(kycPages("admin").map((p) => p.key)).toEqual(["id", "contact", "documents"]);
    expect(kycPages("broker").map((p) => p.key)).toEqual(["id", "contact", "business"]);
    for (const role of ["tenant", "member", "custodian", "caretaker", "system-admin"] as const) {
      expect(kycPages(role).map((p) => p.key)).toEqual(["id", "contact"]);
    }
  });

  it("only owners have the Documents page; the Business link has no sub-page", () => {
    expect(findKycPage("admin", "documents")).not.toBeNull();
    expect(findKycPage("tenant", "documents")).toBeNull();
    expect(findKycPage("broker", "business")).toBeNull();
    expect(findKycPage("tenant", "nope")).toBeNull();
  });

  it("links: the list, a sub-page, and the broker's own business profile page", () => {
    expect(kycHref("tenant")).toBe("/dashboard/tenant/settings/kyc");
    const id = findKycPage("tenant", "id");
    expect(id && kycHref("tenant", id)).toBe("/dashboard/tenant/settings/kyc/id");
    const business = kycPages("broker").find((p) => p.key === "business");
    expect(business && kycHref("broker", business)).toBe("/dashboard/broker/profile");
  });

  it("the old owner Verification address moves to Documents; others don't move", () => {
    expect(movedSectionHref("admin", "verification")).toBe(
      "/dashboard/admin/settings/kyc/documents",
    );
    expect(movedSectionHref("tenant", "verification")).toBeNull();
    expect(movedSectionHref("admin", "profile")).toBeNull();
  });
});
