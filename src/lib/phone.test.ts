import { describe, expect, it } from "vitest";

import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  formatPhone,
  isValidE164,
  isValidMobile,
  isValidNationalId,
  nationalDigits,
  normalizeNationalId,
  normalizeStoredPhone,
  parsePhone,
  toE164,
} from "@/lib/phone";

describe("toE164", () => {
  it("composes a dial code and national number", () => {
    expect(toE164("+254", "712345678")).toBe("+254712345678");
  });

  it("drops a national trunk zero and separators", () => {
    expect(toE164("+254", "0712 345 678")).toBe("+254712345678");
  });

  it("accepts a dial code without a leading plus", () => {
    expect(toE164("254", "712345678")).toBe("+254712345678");
  });

  it("returns an empty string when there is no national number", () => {
    expect(toE164("+254", "")).toBe("");
    expect(toE164("+254", "abc")).toBe("");
  });
});

describe("nationalDigits", () => {
  it("keeps digits only and strips leading zeros", () => {
    expect(nationalDigits("(0712) 345-678")).toBe("712345678");
  });
});

describe("isValidE164", () => {
  it("accepts well-formed E.164 numbers", () => {
    expect(isValidE164("+254712345678")).toBe(true);
  });

  it("rejects numbers without a country code", () => {
    expect(isValidE164("0712345678")).toBe(false);
    expect(isValidE164("+0123456789")).toBe(false);
    expect(isValidE164("")).toBe(false);
  });
});

describe("normalizeStoredPhone", () => {
  it("round-trips an already-normalised E.164 number", () => {
    expect(normalizeStoredPhone("+254712345678")).toBe("+254712345678");
  });

  it("prefixes a local Kenyan number with the default country", () => {
    expect(normalizeStoredPhone("0712345678")).toBe("+254712345678");
    expect(normalizeStoredPhone("712345678")).toBe("+254712345678");
  });

  it("strips separators and preserves an explicit prefix", () => {
    expect(normalizeStoredPhone("+254 712 345 678")).toBe("+254712345678");
  });

  it("recovers an international number typed without the plus", () => {
    expect(normalizeStoredPhone("254712345678")).toBe("+254712345678");
    expect(normalizeStoredPhone("256712345678")).toBe("+256712345678");
  });

  it("honours a caller-supplied default country", () => {
    expect(normalizeStoredPhone("712345678", "+256")).toBe("+256712345678");
  });

  it("returns an empty string for empty or non-numeric input", () => {
    expect(normalizeStoredPhone("")).toBe("");
    expect(normalizeStoredPhone("  ")).toBe("");
    expect(normalizeStoredPhone("n/a")).toBe("");
  });

  it("round-trips an already-normalised value unchanged", () => {
    const value = "+254712345678";
    expect(normalizeStoredPhone(value)).toBe(value);
  });
});

describe("parsePhone", () => {
  it("splits a Kenyan number into dial code and national number", () => {
    expect(parsePhone("+254712345678")).toEqual({
      country: { code: "KE", dial: "+254", name: "Kenya" },
      national: "712345678",
    });
  });

  it("recognises a US number", () => {
    expect(parsePhone("+15551234567")?.country.code).toBe("US");
  });

  it("returns null for empty or unrecognised values", () => {
    expect(parsePhone("")).toBeNull();
    expect(parsePhone("0712345678")).toBeNull();
  });
});

describe("formatPhone", () => {
  it("groups the national number for display", () => {
    expect(formatPhone("+254712345678")).toBe("+254 712 345 678");
  });

  it("falls back to the raw value when it cannot be parsed", () => {
    expect(formatPhone("not-a-number")).toBe("not-a-number");
  });
});

describe("national ID helpers", () => {
  it("normalises case and separators", () => {
    expect(normalizeNationalId(" 12-345 678 ")).toBe("12345678");
  });

  it("accepts alphanumeric ids of a sane length", () => {
    expect(isValidNationalId("12345678")).toBe(true);
    expect(isValidNationalId("AB123456")).toBe(true);
  });

  it("rejects too-short and too-long values", () => {
    expect(isValidNationalId("123")).toBe(false);
    expect(isValidNationalId("A".repeat(33))).toBe(false);
  });
});

describe("countries", () => {
  it("defaults to Kenya", () => {
    expect(DEFAULT_COUNTRY.code).toBe("KE");
    expect(DEFAULT_COUNTRY.dial).toBe("+254");
  });

  it("includes Kenya among the options", () => {
    expect(COUNTRIES.map((c) => c.code)).toContain("KE");
  });
});

describe("isValidMobile (decision 2026-12-05)", () => {
  it("Kenya: +254 then 9 digits starting 7 or 1; 0712… and 712… both become that", () => {
    expect(isValidMobile("+254712345678")).toBe(true);
    expect(isValidMobile("+254700000000")).toBe(true);
    expect(isValidMobile("+254112345678")).toBe(true);
    expect(isValidMobile(toE164("+254", "0712 345 678"))).toBe(true);
    expect(isValidMobile(toE164("+254", "712345678"))).toBe(true);
  });

  it("refuses too many or too few digits, landlines and junk", () => {
    expect(isValidMobile("+2547123456789")).toBe(false);
    expect(isValidMobile(toE164("+254", "07123456789"))).toBe(false);
    expect(isValidMobile("+25471234567")).toBe(false);
    expect(isValidMobile("+254202345678")).toBe(false); // Nairobi landline
    expect(isValidMobile("")).toBe(false);
    expect(isValidMobile("0712345678")).toBe(false);
    expect(isValidMobile("+254 712 345 678")).toBe(false);
  });

  it("checks each listed country's own plan", () => {
    for (const valid of [
      "+256772123456",
      "+255754123456",
      "+250788123456",
      "+251911234567",
      "+2348031234567",
      "+27821234567",
      "+447911123456",
      "+12025550123",
    ]) {
      expect(isValidMobile(valid), valid).toBe(true);
    }
    expect(isValidMobile("+256772123")).toBe(false);
    expect(isValidMobile("+44791112345678")).toBe(false);
  });
});
