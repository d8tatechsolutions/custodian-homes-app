import { describe, expect, it } from "vitest";
import {
  isBusinessChoice,
  isLaunchCountry,
  isLaunchDial,
  isLaunchPhone,
  launchCountryName,
} from "@/lib/launch-countries";

describe("launch countries (decision 2026-12-10)", () => {
  it("accepts Kenyan and Somali numbers only", () => {
    expect(isLaunchPhone("+254712345678")).toBe(true);
    expect(isLaunchPhone("+252612345678")).toBe(true);
    expect(isLaunchPhone("+256712345678")).toBe(false);
    expect(isLaunchPhone("+447700900123")).toBe(false);
    expect(isLaunchPhone(undefined)).toBe(false);
  });

  it("knows the dial codes and country codes", () => {
    expect(isLaunchDial("+254")).toBe(true);
    expect(isLaunchDial("+252")).toBe(true);
    expect(isLaunchDial("+255")).toBe(false);
    expect(isLaunchCountry("KE")).toBe(true);
    expect(isLaunchCountry("SO")).toBe(true);
    expect(isLaunchCountry("UG")).toBe(false);
    expect(launchCountryName("SO")).toBe("Somalia");
  });

  it("treats every sign-up choice except Member as a business account", () => {
    expect(isBusinessChoice("member")).toBe(false);
    for (const choice of ["owner", "manager", "developer", "admin"] as const) {
      expect(isBusinessChoice(choice)).toBe(true);
    }
  });
});
