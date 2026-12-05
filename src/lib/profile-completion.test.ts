import { describe, expect, it } from "vitest";
import { isProfileComplete } from "./profile-completion";

describe("isProfileComplete", () => {
  it("returns false for null or undefined user", () => {
    expect(isProfileComplete(null)).toBe(false);
    expect(isProfileComplete(undefined)).toBe(false);
  });

  it("returns false when name is missing or whitespace", () => {
    expect(
      isProfileComplete({
        email: "tenant@home.co",
        name: "",
        phone: "+254712345678",
      }),
    ).toBe(false);
  });

  it("returns false when name is equal to email (invite placeholder)", () => {
    expect(
      isProfileComplete({
        email: "custodian@home.co",
        name: "custodian@home.co",
        phone: "+254712345678",
      }),
    ).toBe(false);

    expect(
      isProfileComplete({
        email: "Custodian@Home.co",
        name: "custodian@home.co",
        phone: "+254712345678",
      }),
    ).toBe(false);
  });

  it("returns false when phone is missing or not valid E.164", () => {
    expect(
      isProfileComplete({
        email: "tenant@home.co",
        name: "Tenant Name",
        phone: "",
      }),
    ).toBe(false);

    expect(
      isProfileComplete({
        email: "tenant@home.co",
        name: "Tenant Name",
        phone: "0712345678",
      }),
    ).toBe(false);
  });

  it("returns true with a name and a valid phone; the ID number is not needed (decision 2026-12-05)", () => {
    expect(
      isProfileComplete({
        email: "tenant@home.co",
        name: "Tenant Name",
        phone: "+254712345678",
      }),
    ).toBe(true);
  });
});
