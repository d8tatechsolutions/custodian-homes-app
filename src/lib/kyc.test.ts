import { describe, expect, it } from "vitest";
import { idNumberInput, idNumberNeeded, kycPagesFor, maskIdNumber } from "@/lib/kyc";

describe("Identity & verification rules (decision 2026-12-05)", () => {
  it("owner accounts and brokers need the ID number; everyone else may add it", () => {
    expect(idNumberNeeded("admin")).toBe(true);
    expect(idNumberNeeded("broker")).toBe(true);
    for (const role of ["tenant", "member", "custodian", "caretaker", "system-admin", "", null]) {
      expect(idNumberNeeded(role)).toBe(false);
    }
  });

  it("pages: ID number and Email and mobile for all; Documents for owners; Business for brokers", () => {
    expect(kycPagesFor("admin")).toEqual(["id", "contact", "documents"]);
    expect(kycPagesFor("broker")).toEqual(["id", "contact", "business"]);
    expect(kycPagesFor("tenant")).toEqual(["id", "contact"]);
    expect(kycPagesFor(undefined)).toEqual(["id", "contact"]);
  });

  it("accepts an empty value (to remove it) or 4 to 32 letters or digits", () => {
    expect(idNumberInput.safeParse({ idNumber: "" }).success).toBe(true);
    expect(idNumberInput.safeParse({ idNumber: "  12-345 678 " }).success).toBe(true);
    expect(idNumberInput.safeParse({ idNumber: "AB123456" }).success).toBe(true);
    expect(idNumberInput.safeParse({ idNumber: "12" }).success).toBe(false);
    expect(idNumberInput.safeParse({ idNumber: "1".repeat(40) }).success).toBe(false);
    expect(idNumberInput.safeParse({ idNumber: "1".repeat(65) }).success).toBe(false);
  });

  it("refuses anything but text (no query objects)", () => {
    for (const idNumber of [{ $ne: null }, ["1234"], 12345678, null, true]) {
      expect(idNumberInput.safeParse({ idNumber }).success).toBe(false);
    }
    expect(idNumberInput.safeParse({}).success).toBe(false);
  });

  it("masks all but the last 4 characters", () => {
    expect(maskIdNumber("12345678")).toBe("••••5678");
    expect(maskIdNumber("")).toBe("");
  });
});
