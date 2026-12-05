import { describe, expect, it } from "vitest";
import { publicMenuLinks } from "@/components/SiteHeader";
import { dashboardHrefFor, savedHrefFor, settingsHrefFor } from "@/lib/account-links";

describe("top bar links per role (decision 2026-12-05)", () => {
  it("Dashboard and Settings open the person's own dashboard", () => {
    expect(dashboardHrefFor("member")).toBe("/dashboard/member");
    expect(dashboardHrefFor("admin")).toBe("/dashboard/admin");
    expect(settingsHrefFor("broker")).toBe("/dashboard/broker/settings");
    expect(dashboardHrefFor("nobody")).toBe("/");
    expect(settingsHrefFor(undefined)).toBe("/");
  });

  it("Saved: tenants and members open their account's Favourites; others the device list", () => {
    expect(savedHrefFor("tenant")).toBe("/dashboard/tenant/favourites");
    expect(savedHrefFor("member")).toBe("/dashboard/member/favourites");
    for (const role of ["admin", "custodian", "caretaker", "broker", "system-admin", null]) {
      expect(savedHrefFor(role)).toBe("/saved");
    }
  });

  it("the public menu lists each page once, with the Marketplace behind its flag", () => {
    const off = publicMenuLinks({ marketplace: false, role: "tenant" }).map((l) => l.href);
    expect(off).toEqual(["/", "/properties", "/dashboard/tenant/favourites", "/pricing"]);
    const on = publicMenuLinks({ marketplace: true }).map((l) => l.href);
    expect(on).toEqual(["/", "/properties", "/marketplace", "/saved", "/pricing"]);
    expect(new Set(on).size).toBe(on.length);
  });
});
