import { describe, expect, it } from "vitest";
import { countryName } from "@/lib/country-name";
import { phoneCountry, toIso2, userCountry } from "@/lib/user-country";

describe("a person's country (decision 2026-12-10)", () => {
  it("reads the codes ID documents carry", () => {
    expect(toIso2("KEN")).toBe("KE");
    expect(toIso2("som")).toBe("SO");
    expect(toIso2("D")).toBe("DE");
    expect(toIso2("US")).toBe("US");
    expect(toIso2("XXX")).toBe("");
    expect(toIso2(undefined)).toBe("");
  });

  it("reads a mobile number's country, also where a code is shared", () => {
    expect(phoneCountry("+254712345678")).toBe("KE");
    expect(phoneCountry("+447400123456")).toBe("GB");
    expect(phoneCountry("0712345678")).toBe("");
    expect(phoneCountry("")).toBe("");
  });

  it("lets a verified ID win over the number, and only a verified one", () => {
    const phone = "+254712345678";
    expect(userCountry({ phone, identityCheck: { status: "verified", country: "SO" } })).toEqual({
      code: "SO",
      source: "id",
    });
    expect(userCountry({ phone, identityCheck: { status: "in_review", country: "SO" } })).toEqual({
      code: "KE",
      source: "phone",
    });
    expect(userCountry(null)).toEqual({ code: "", source: "" });
  });

  it("names a country in the reader's language", () => {
    expect(countryName("DE", "en")).toBe("Germany");
    expect(countryName("DE", "sw")).toBe("Ujerumani");
    expect(countryName("")).toBe("");
  });
});
